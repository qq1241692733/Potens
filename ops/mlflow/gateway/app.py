"""Identity-aware gateway in front of MLflow.

Why this exists
---------------
Upstream MLflow OSS ships an optional basic-auth app whose accounts live in
MLflow's own database.  Running it here would give the product a *second* user
table — register in Potens, then register again in MLflow, with no way to keep
the two in sync.  This gateway replaces that app:

* accounts, password hashes and the JWT secret are read from Potens' own files
  (``data/system/auth``), so registration/deactivation is shared by construction;
* every trace is attributed to the account that caused it (``potens_user``);
* non-admin callers only ever see their own traces, even if they craft an id.

Layout
------
``/login``, ``/logout``, ``/sso``, ``/health`` are ours; everything else is a
transparent reverse proxy to ``MLFLOW_UPSTREAM`` (the MLflow server, which is
not published to the host at all).  See ``policy.py`` for the scoping rules.
"""

from __future__ import annotations

import base64
from contextlib import asynccontextmanager
import html
import json
import logging
import os
import sys
import time
from typing import Any, AsyncIterator
from urllib.parse import quote

import httpx
from fastapi import FastAPI, Form, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response, StreamingResponse

from . import policy
from .identity import Identity, IdentityStore, SESSION_COOKIE, describe_settings

logger = logging.getLogger("mlflow-gateway")
logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(levelname)s %(name)s %(message)s")

UPSTREAM = os.environ.get("MLFLOW_UPSTREAM", "http://mlflow:5000").rstrip("/")
EXPERIMENT_NAME = os.environ.get("POTENS_MLFLOW_EXPERIMENT", "potens")
MAX_BODY_BYTES = int(os.environ.get("POTENS_MLFLOW_MAX_BODY_BYTES", str(32 * 1024 * 1024)))
OWNER_CACHE_TTL = 60.0

_HOP_BY_HOP = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
}
_FILTERED_RESPONSE_ROUTES = (
    "/experiments/search",
    "/experiments/get",
    "/experiments/get-by-name",
    "/runs/search",
    "/traces/batchGet",
    "/traces/search",
)

store = IdentityStore()

_experiment_state: dict[str, Any] = {"ids": set(), "checked_at": 0.0}
_owner_cache: dict[str, tuple[str | None, float]] = {}


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.client = httpx.AsyncClient(
        timeout=httpx.Timeout(120.0, connect=10.0),
        follow_redirects=False,
        trust_env=False,
    )
    settings = describe_settings(store)
    print(
        f"[mlflow-gateway] upstream={UPSTREAM} experiment={EXPERIMENT_NAME!r} "
        f"auth_enabled={settings['auth_enabled']} users={settings['users']} "
        f"service_user={settings['service_user']!r}",
        file=sys.stderr,
    )
    try:
        await _experiment_ids(force=True)
    except Exception as exc:  # pragma: no cover - upstream may start later
        print(f"[mlflow-gateway] experiment lookup deferred ({exc})", file=sys.stderr)
    try:
        yield
    finally:
        await app.state.client.aclose()


app = FastAPI(title="Potens MLflow Gateway", docs_url=None, redoc_url=None, lifespan=lifespan)


# ---------------------------------------------------------------------------
# Upstream helpers
# ---------------------------------------------------------------------------


async def _experiment_ids(force: bool = False) -> set[str]:
    """Experiment ids a non-admin may touch — effectively the tracing one."""

    now = time.monotonic()
    cached_ids = set(_experiment_state["ids"])  # type: ignore[arg-type]
    # An empty result is never cached for long: the experiment is created by the
    # first trace, and caching "nothing" would lock users out right after
    # start-up (they would get 403 on the experiment they just created).
    ttl = 60.0 if cached_ids else 2.0
    if not force and now - float(_experiment_state["checked_at"]) < ttl:
        return cached_ids

    ids: set[str] = set()
    client: httpx.AsyncClient = app.state.client
    try:
        response = await client.get(
            f"{UPSTREAM}/api/2.0/mlflow/experiments/get-by-name",
            params={"experiment_name": EXPERIMENT_NAME},
        )
        if response.status_code == 200:
            experiment = (response.json() or {}).get("experiment") or {}
            if experiment.get("experiment_id"):
                ids.add(str(experiment["experiment_id"]))
    except Exception as exc:
        logger.warning("experiment lookup failed: %s", exc)
    _experiment_state.update({"ids": ids, "checked_at": now})
    return ids


async def _trace_owner(trace_id: str) -> str | None:
    """Owner tag of a trace, cached briefly (UI opens a trace several times)."""

    cached = _owner_cache.get(trace_id)
    now = time.monotonic()
    if cached and now - cached[1] < OWNER_CACHE_TTL:
        return cached[0]
    client: httpx.AsyncClient = app.state.client
    owner: str | None = None
    try:
        response = await client.get(f"{UPSTREAM}/api/3.0/mlflow/traces/{trace_id}")
        if response.status_code == 200:
            owner = policy.trace_owner_of_payload(response.json())
        elif response.status_code == 404:
            owner = None
    except Exception as exc:
        logger.warning("trace owner lookup failed for %s: %s", trace_id, exc)
    _owner_cache[trace_id] = (owner, now)
    if len(_owner_cache) > 4096:
        cutoff = now - OWNER_CACHE_TTL
        for key in [k for k, (_, ts) in _owner_cache.items() if ts < cutoff]:
            _owner_cache.pop(key, None)
    return owner


# ---------------------------------------------------------------------------
# Authentication
# ---------------------------------------------------------------------------


def _basic_credentials(request: Request) -> tuple[str, str] | None:
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("basic "):
        return None

    try:
        decoded = base64.b64decode(header[6:].strip()).decode("utf-8")
    except Exception:
        return None
    if ":" not in decoded:
        return None
    username, password = decoded.split(":", 1)
    return username, password


def _resolve_identity(request: Request) -> Identity | None:
    """Try every accepted credential shape, cheapest first."""

    if not store.auth_enabled():
        # Single-user Potens (auth.enabled=false) treats every caller as the
        # local administrator; mirroring that keeps one deployment shape.
        return Identity(username="local-admin", user_id="local-admin", role="admin", via="open")

    session = request.cookies.get(SESSION_COOKIE)
    if session:
        identity = store.read_session(session)
        if identity is not None:
            return identity

    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        token = header[7:].strip()
        identity = store.verify_service_token(token) or store.verify_jwt(token)
        if identity is not None:
            return identity

    credentials = _basic_credentials(request)
    if credentials is not None:
        username, password = credentials
        identity = store.verify_service_credentials(username, password)
        if identity is None:
            identity = store.verify_credentials(username, password)
        if identity is not None:
            return identity

    return None


def _wants_html(request: Request) -> bool:
    accept = request.headers.get("accept", "")
    return request.method == "GET" and "text/html" in accept and not request.url.path.startswith(
        ("/api", "/ajax-api", "/v1", "/health")
    )


def _unauthorized(request: Request) -> Response:
    if _wants_html(request):
        target = request.url.path
        if request.url.query:
            target = f"{target}?{request.url.query}"
        return RedirectResponse(f"/login?next={quote(target, safe='/')}", status_code=302)
    return JSONResponse(
        {"error_code": "UNAUTHENTICATED", "message": "Potens account required"},
        status_code=401,
        headers={"WWW-Authenticate": 'Basic realm="Potens MLflow"'},
    )


def _cookie_value(token: str, *, max_age: int) -> str:
    parts = [
        f"{SESSION_COOKIE}={token}",
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        f"Max-Age={max_age}",
    ]
    if store.cookie_secure:
        parts.append("Secure")
    return "; ".join(parts)


# ---------------------------------------------------------------------------
# Own endpoints
# ---------------------------------------------------------------------------


@app.get("/health")
async def health() -> JSONResponse:
    ids = await _experiment_ids()
    return JSONResponse(
        {
            "status": "ok",
            "upstream": UPSTREAM,
            "experiment": {"name": EXPERIMENT_NAME, "ids": sorted(ids)},
            **describe_settings(store),
        }
    )


_LOGIN_PAGE = """<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>登录 · Potens 调用观测</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
                 "Microsoft YaHei", sans-serif;
    background: radial-gradient(1200px 600px at 20% 0%, #1e293b 0%, #0f172a 55%, #0b1120 100%);
    color: #e2e8f0;
  }
  .card {
    width: min(400px, calc(100vw - 32px)); padding: 32px;
    background: rgba(15, 23, 42, 0.86); border: 1px solid rgba(148, 163, 184, 0.22);
    border-radius: 16px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
  }
  h1 { margin: 0 0 6px; font-size: 20px; font-weight: 600; }
  p.sub { margin: 0 0 24px; font-size: 13px; color: #94a3b8; line-height: 1.5; }
  label { display: block; font-size: 12px; color: #94a3b8; margin-bottom: 6px; }
  input {
    width: 100%; padding: 10px 12px; margin-bottom: 16px; border-radius: 10px;
    border: 1px solid rgba(148, 163, 184, 0.3); background: rgba(2, 6, 23, 0.6);
    color: #e2e8f0; font-size: 14px; outline: none;
  }
  input:focus { border-color: #6366f1; box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.18); }
  button {
    width: 100%; padding: 11px 12px; border: 0; border-radius: 10px; cursor: pointer;
    background: linear-gradient(135deg, #6366f1, #8b5cf6); color: white;
    font-size: 14px; font-weight: 600;
  }
  button:hover { filter: brightness(1.06); }
  .error {
    margin-bottom: 16px; padding: 10px 12px; border-radius: 10px; font-size: 13px;
    background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.35);
    color: #fca5a5;
  }
  .hint { margin-top: 18px; font-size: 12px; color: #64748b; line-height: 1.6; }
  a { color: #818cf8; text-decoration: none; }
</style>
</head>
<body>
  <form class="card" method="post" action="/login">
    <h1>Potens 调用观测</h1>
    <p class="sub">使用与 Potens 相同的账号登录，无需单独注册。</p>
    __ERROR__
    <label for="username">账号</label>
    <input id="username" name="username" autocomplete="username" autofocus required>
    <label for="password">密码</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required>
    <input type="hidden" name="next" value="__NEXT__">
    <button type="submit">登录</button>
    <p class="hint">MLflow 的 trace 按账号隔离，你只能看到自己账号的调用记录。
      返回 <a href="/">控制台</a>。</p>
  </form>
</body>
</html>
"""


def _render_login(next_path: str, error: str = "") -> HTMLResponse:
    block = f'<div class="error">{html.escape(error)}</div>' if error else ""
    page = _LOGIN_PAGE.replace("__ERROR__", block).replace("__NEXT__", html.escape(next_path))
    return HTMLResponse(page)


def _safe_next(value: str) -> str:
    """Only allow same-origin relative redirects (no open redirect)."""

    value = (value or "/").strip()
    if not value.startswith("/") or value.startswith("//"):
        return "/"
    return value


@app.get("/login", response_class=HTMLResponse)
async def login_form(request: Request, next: str = "/") -> Response:
    if not store.auth_enabled():
        return RedirectResponse(_safe_next(next), status_code=302)
    identity = _resolve_identity(request)
    if identity is not None:
        return RedirectResponse(_safe_next(next), status_code=302)
    return _render_login(_safe_next(next))


@app.post("/login", response_class=HTMLResponse)
async def login_submit(
    username: str = Form(...),
    password: str = Form(...),
    next: str = Form("/"),
) -> Response:
    target = _safe_next(next)
    if not store.auth_enabled():
        return RedirectResponse(target, status_code=303)
    identity = store.verify_credentials(username.strip(), password)
    if identity is None:
        return _render_login(target, "账号或密码不正确")
    try:
        token = store.issue_session(identity)
    except RuntimeError:
        return _render_login(target, "服务端尚未生成会话密钥，请先启用 Potens 鉴权并重启")
    response = RedirectResponse(target, status_code=303)
    response.headers["set-cookie"] = _cookie_value(token, max_age=store.session_seconds)
    logger.info("login ok user=%s via=password", identity.username)
    return response


@app.get("/logout")
async def logout() -> Response:
    response = RedirectResponse("/login", status_code=303)
    response.headers["set-cookie"] = _cookie_value("", max_age=0)
    return response


@app.get("/sso")
async def sso(request: Request, t: str = "", next: str = "/") -> Response:
    """Hand-off from Potens: ``/sso?t=<Potens JWT>`` sets the session cookie.

    The ticket is a normal Potens access token, verified with the same secret,
    so "logged in to Potens" is enough to open the MLflow console.  A short
    expiry is enforced by whoever mints it (the backend uses 120 s).
    """

    identity = store.verify_jwt(t)
    if identity is None:
        return _render_login(_safe_next(next), "登录凭证无效或已过期，请重试")
    try:
        token = store.issue_session(identity)
    except RuntimeError:
        return _render_login(_safe_next(next), "服务端尚未生成会话密钥，请先启用 Potens 鉴权并重启")
    response = RedirectResponse(_safe_next(next), status_code=303)
    response.headers["set-cookie"] = _cookie_value(token, max_age=store.session_seconds)
    logger.info("sso ok user=%s", identity.username)
    return response


# ---------------------------------------------------------------------------
# Reverse proxy
# ---------------------------------------------------------------------------


def _upstream_url(path: str, query: str) -> str:
    url = f"{UPSTREAM}/{path}" if path else f"{UPSTREAM}/"
    if query:
        url = f"{url}?{query}"
    return url


def _request_headers(request: Request, identity: Identity) -> dict[str, str]:
    headers: dict[str, str] = {}
    for key, value in request.headers.items():
        lower = key.lower()
        if lower in _HOP_BY_HOP or lower in {"host", "content-length", "authorization", "cookie"}:
            continue
        headers[key] = value
    # Keep other cookies (MLflow UI sets none that matter) but never leak ours.
    raw_cookie = request.headers.get("cookie", "")
    if raw_cookie:
        kept = [
            chunk.strip()
            for chunk in raw_cookie.split(";")
            if chunk.strip() and not chunk.strip().startswith(f"{SESSION_COOKIE}=")
        ]
        if kept:
            headers["cookie"] = "; ".join(kept)
    headers.update(identity.header_values())
    return headers


def _should_buffer_response(path: str) -> bool:
    route = policy.route_of(path)
    return route.startswith(_FILTERED_RESPONSE_ROUTES)


def _response_headers(response: httpx.Response, *, decoded: bool) -> dict[str, str]:
    headers: dict[str, str] = {}
    for key, value in response.headers.items():
        lower = key.lower()
        if lower in _HOP_BY_HOP or lower in {"content-length", "set-cookie"}:
            continue
        if decoded and lower == "content-encoding":
            continue
        headers[key] = value
    return headers


@app.api_route(
    "/{path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
)
async def proxy(request: Request, path: str) -> Response:
    identity = _resolve_identity(request)
    if identity is None:
        return _unauthorized(request)

    route = policy.route_of("/" + path)
    experiment_ids = await _experiment_ids()

    denial = policy.authorize(identity, request.method, "/" + path)
    if denial is not None:
        return JSONResponse({"error_code": "PERMISSION_DENIED", "message": denial}, status_code=403)

    trace_id = policy.trace_id_of("/" + path)
    if trace_id and not identity.is_admin and not identity.is_service:
        owner = await _trace_owner(trace_id)
        if owner != identity.username:
            # 404 rather than 403: the existence of another tenant's trace is
            # itself information this account should not receive.
            return JSONResponse(
                {"error_code": "RESOURCE_DOES_NOT_EXIST", "message": f"Trace {trace_id} not found"},
                status_code=404,
            )

    body = await request.body()
    if len(body) > MAX_BODY_BYTES:
        return JSONResponse(
            {"error_code": "INVALID_PARAMETER_VALUE", "message": "Request body too large for the gateway"},
            status_code=413,
        )

    try:
        body = policy.rewrite_request_body("/" + path, request.method, body, identity, experiment_ids)
    except policy.ScopeError as exc:
        return JSONResponse(
            {"error_code": "INVALID_PARAMETER_VALUE", "message": str(exc)}, status_code=400
        )
    query = policy.rewrite_query("/" + path, request.url.query, identity, experiment_ids)
    if query is None:
        return JSONResponse(
            {"error_code": "PERMISSION_DENIED", "message": "this account may not read that experiment"},
            status_code=403,
        )
    headers = _request_headers(request, identity)

    client: httpx.AsyncClient = app.state.client
    upstream_request = client.build_request(
        request.method,
        _upstream_url(path, query),
        headers=headers,
        content=body,
    )
    try:
        upstream = await client.send(upstream_request, stream=True)
    except httpx.HTTPError as exc:
        logger.warning("upstream unavailable: %s", exc)
        return JSONResponse(
            {"error_code": "ENDPOINT_NOT_FOUND", "message": f"MLflow tracking server unreachable: {exc}"},
            status_code=502,
        )

    content_type = upstream.headers.get("content-type", "")
    if route == "/experiments/create" and upstream.status_code == 200:
        # A new experiment may be the tracing one (first trace of a deployment),
        # so drop the cached id immediately rather than after the TTL.
        _experiment_state["checked_at"] = 0.0
    if upstream.status_code == 200 and "application/json" in content_type and _should_buffer_response(route):
        raw = await upstream.aread()
        await upstream.aclose()
        try:
            payload = json.loads(raw)
        except ValueError:
            return Response(content=raw, status_code=upstream.status_code, headers=_response_headers(upstream, decoded=True))
        filtered = policy.filter_response("/" + path, payload, identity, experiment_ids)
        return JSONResponse(
            filtered,
            status_code=upstream.status_code,
            headers=_response_headers(upstream, decoded=True),
        )

    async def stream_body() -> AsyncIterator[bytes]:
        try:
            async for chunk in upstream.aiter_raw():
                yield chunk
        finally:
            await upstream.aclose()

    return StreamingResponse(
        stream_body(),
        status_code=upstream.status_code,
        headers=_response_headers(upstream, decoded=False),
    )
