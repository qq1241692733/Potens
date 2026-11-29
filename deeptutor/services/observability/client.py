"""Read side of the observability stack: Potens → MLflow, per account.

The traces themselves are written by MLflow's SDK from inside the backend
(``ops/mlflow/potens_tracing.py``, no Potens code involved).  This module only
*reads* them back for the "My calls" page, so the frontend never needs a second
login and never talks to MLflow directly:

    browser → /api/observability/*  (Potens auth)  → MLflow

Every query is owner-scoped: a normal account can only ever ask for traces it
owns, because the owner tag is taken from the authenticated request rather than
from a client parameter.  Admins may pass ``user=`` to look at one account, and
otherwise get an account roll-up.

Configuration (all optional; without them the feature reports "disabled"):

``DEEPTUTOR_MLFLOW_SERVER_URL``
    Internal MLflow URL (``http://mlflow:5000``). Preferred: it skips the
    gateway hop. ``MLFLOW_TRACKING_URI`` is used as a fallback.
``MLFLOW_TRACKING_USERNAME`` / ``MLFLOW_TRACKING_PASSWORD``
    Credentials when the URL points at the gateway instead of the server.
``POTENS_MLFLOW_EXPERIMENT``
    Experiment holding the traces (default ``potens``).
``POTENS_MLFLOW_PUBLIC_URL``
    Browser-facing MLflow URL, for the "open full console" hand-off.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import logging
import os
import re
import time
from typing import Any

import httpx

logger = logging.getLogger(__name__)

EXPERIMENT_ENV = "POTENS_MLFLOW_EXPERIMENT"
PUBLIC_URL_ENV = "POTENS_MLFLOW_PUBLIC_URL"
TAG_USER = "potens_user"

_EXPERIMENT_CACHE: dict[str, Any] = {"name": "", "id": None, "checked_at": 0.0}
_DURATION_RE = re.compile(r"^(?P<value>[0-9.]+)s$")


class MLflowUnavailable(RuntimeError):
    """The tracking server is not configured or not reachable."""


# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------


def _base_url() -> str:
    for key in ("DEEPTUTOR_MLFLOW_SERVER_URL", "DEEPTUTOR_MLFLOW_INTERNAL_URL", "MLFLOW_TRACKING_URI"):
        value = (os.environ.get(key) or "").strip().rstrip("/")
        if value.startswith(("http://", "https://")):
            return value
    return ""


def experiment_name() -> str:
    return (os.environ.get(EXPERIMENT_ENV) or "potens").strip() or "potens"


def public_url() -> str:
    return (os.environ.get(PUBLIC_URL_ENV) or "").strip().rstrip("/")


def enabled() -> bool:
    return bool(_base_url())


def settings_snapshot() -> dict[str, Any]:
    return {
        "enabled": enabled(),
        "server": _base_url(),
        "experiment": experiment_name(),
        "public_url": public_url(),
        "auth": bool(os.environ.get("MLFLOW_TRACKING_USERNAME")),
    }


def _headers() -> dict[str, str]:
    username = (os.environ.get("MLFLOW_TRACKING_USERNAME") or "").strip()
    password = os.environ.get("MLFLOW_TRACKING_PASSWORD") or ""
    headers = {"content-type": "application/json"}
    if username:
        import base64

        token = base64.b64encode(f"{username}:{password}".encode()).decode()
        headers["authorization"] = f"Basic {token}"
    return headers


def _client() -> httpx.AsyncClient:
    if not enabled():
        raise MLflowUnavailable("MLflow tracking is not configured")
    # trust_env=False: this is a container-internal call, and the sandbox may
    # export HTTP(S)_PROXY (see the project's own notes) — a proxy would turn a
    # local call into a 404 from the proxy instead of reaching MLflow.
    return httpx.AsyncClient(
        base_url=_base_url(), headers=_headers(), timeout=httpx.Timeout(15.0), trust_env=False
    )


# ---------------------------------------------------------------------------
# Experiment
# ---------------------------------------------------------------------------


async def experiment_id(*, refresh: bool = False) -> str | None:
    name = experiment_name()
    now = time.monotonic()
    if (
        not refresh
        and _EXPERIMENT_CACHE["name"] == name
        and now - float(_EXPERIMENT_CACHE["checked_at"]) < 60.0
    ):
        return _EXPERIMENT_CACHE["id"]

    resolved: str | None = None
    try:
        async with _client() as client:
            response = await client.get(
                "/api/2.0/mlflow/experiments/get-by-name",
                params={"experiment_name": name},
            )
            if response.status_code == 200:
                experiment = (response.json() or {}).get("experiment") or {}
                resolved = str(experiment.get("experiment_id") or "") or None
            elif response.status_code == 404:
                resolved = None
            else:
                logger.warning("experiment lookup failed: HTTP %s", response.status_code)
    except (httpx.HTTPError, MLflowUnavailable) as exc:
        logger.debug("experiment lookup unavailable: %s", exc)
        raise MLflowUnavailable(str(exc)) from exc

    _EXPERIMENT_CACHE.update({"name": name, "id": resolved, "checked_at": now})
    return resolved


# ---------------------------------------------------------------------------
# Normalisation helpers
# ---------------------------------------------------------------------------


def _parse_duration_ms(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        # v2 API reports milliseconds.
        return float(value)
    text = str(value).strip()
    match = _DURATION_RE.match(text)
    if match:
        try:
            return float(match.group("value")) * 1000.0
        except ValueError:
            return None
    return None


def _parse_time(value: Any) -> tuple[str, float | None]:
    """Return ``(iso_string, epoch_ms)`` from MLflow's timestamp shapes."""

    if value is None:
        return "", None
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(value / 1000, tz=timezone.utc).isoformat(), float(value)
    text = str(value).strip()
    if text.isdigit():
        return _parse_time(int(text))
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return text, None
    return text, parsed.timestamp() * 1000.0


def _json_or_none(value: Any) -> Any:
    if not isinstance(value, str) or not value:
        return None
    try:
        return json.loads(value)
    except ValueError:
        return None


def _token_usage(metadata: dict[str, Any]) -> dict[str, int]:
    raw = metadata.get("mlflow.trace.tokenUsage") or metadata.get("mlflow.trace.token_usage")
    data = _json_or_none(raw) if isinstance(raw, str) else raw
    if not isinstance(data, dict):
        return {}
    result: dict[str, int] = {}
    for key, aliases in (
        ("input", ("input_tokens", "prompt_tokens", "input")),
        ("output", ("output_tokens", "completion_tokens", "output")),
        ("total", ("total_tokens", "total")),
    ):
        for alias in aliases:
            if alias in data and isinstance(data[alias], (int, float)):
                result[key] = int(data[alias])
                break
    if "total" not in result and ("input" in result or "output" in result):
        result["total"] = result.get("input", 0) + result.get("output", 0)
    return result


def _tags_of(info: dict[str, Any]) -> dict[str, str]:
    tags = info.get("tags")
    if isinstance(tags, dict):
        return {str(k): str(v) for k, v in tags.items()}
    if isinstance(tags, list):
        return {
            str(item.get("key")): str(item.get("value"))
            for item in tags
            if isinstance(item, dict) and item.get("key")
        }
    return {}


def _preview(value: Any, limit: int = 400) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        return str(value)[:limit]
    parsed = _json_or_none(value)
    if parsed is not None:
        value = json.dumps(parsed, ensure_ascii=False)
    return value[:limit]


def _model_of(info: dict[str, Any], tags: dict[str, str]) -> str:
    for key in ("mlflow.llm.model", "mlflow.llm.model_name", "model"):
        if tags.get(key):
            return tags[key]
    metadata = info.get("trace_metadata") or {}
    return str(metadata.get("mlflow.modelId") or "") if isinstance(metadata, dict) else ""


def normalize_trace(item: dict[str, Any]) -> dict[str, Any]:
    """Map one trace (search or batch-get shape) to the API's view model."""

    info = item.get("trace_info") if isinstance(item.get("trace_info"), dict) else item
    tags = _tags_of(info)
    metadata = info.get("trace_metadata") or {}
    if not isinstance(metadata, dict):
        metadata = {}
    iso_time, epoch_ms = _parse_time(info.get("request_time"))
    duration = _parse_duration_ms(info.get("execution_duration"))

    return {
        "trace_id": str(info.get("trace_id") or ""),
        "name": tags.get("mlflow.traceName") or tags.get("mlflow.trace.name") or "",
        "state": str(info.get("state") or ""),
        "request_time": iso_time,
        "timestamp_ms": epoch_ms,
        "duration_ms": duration,
        "user": tags.get(TAG_USER, ""),
        "user_id": tags.get("potens_user_id", ""),
        "role": tags.get("potens_role", ""),
        "session_id": tags.get("potens_session") or metadata.get("mlflow.trace.session") or "",
        "turn_id": tags.get("potens_turn", ""),
        "source": tags.get("potens_source", ""),
        "model": _model_of(info, tags),
        "tokens": _token_usage(metadata),
        "input_preview": _preview(info.get("request_preview")),
        "output_preview": _preview(info.get("response_preview")),
        "tags": {k: v for k, v in tags.items() if not k.startswith("mlflow.artifact")},
    }


def _otel_value(value: Any) -> Any:
    """Flatten an OTLP ``AnyValue`` JSON object into a plain Python value."""

    if not isinstance(value, dict):
        return value
    if "string_value" in value:
        return value["string_value"]
    if "bool_value" in value:
        return value["bool_value"]
    if "int_value" in value:
        return int(value["int_value"])
    if "double_value" in value:
        return float(value["double_value"])
    if "kvlist_value" in value:
        values = (value["kvlist_value"] or {}).get("values") or []
        return {item.get("key"): _otel_value(item.get("value")) for item in values}
    if "array_value" in value:
        values = (value["array_value"] or {}).get("values") or []
        return [_otel_value(item) for item in values]
    return None


def _span_attributes(span: dict[str, Any]) -> dict[str, Any]:
    attributes: dict[str, Any] = {}
    raw = span.get("attributes")
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, list):
        for item in raw:
            if isinstance(item, dict) and item.get("key"):
                attributes[str(item["key"])] = _otel_value(item.get("value"))
    return attributes


def normalize_span(span: dict[str, Any]) -> dict[str, Any]:
    attributes = _span_attributes(span)
    start = span.get("start_time_unix_nano")
    end = span.get("end_time_unix_nano")
    duration_ms = None
    if isinstance(start, (int, float)) and isinstance(end, (int, float)) and end >= start:
        duration_ms = (end - start) / 1_000_000.0
    return {
        "span_id": span.get("span_id") or "",
        "parent_id": span.get("parent_span_id") or span.get("parent_id") or "",
        "name": span.get("name") or "",
        "type": attributes.get("mlflow.spanType") or "",
        "state": (span.get("status") or {}).get("code") if isinstance(span.get("status"), dict) else "",
        "duration_ms": duration_ms,
        "inputs": _preview(attributes.get("mlflow.spanInputs"), 2000),
        "outputs": _preview(attributes.get("mlflow.spanOutputs"), 2000),
        "model": attributes.get("mlflow.llm.model") or attributes.get("gen_ai.request.model") or "",
        "attributes": {
            key: value
            for key, value in attributes.items()
            if isinstance(value, (str, int, float, bool)) and key not in {"mlflow.spanInputs", "mlflow.spanOutputs"}
        },
    }


# ---------------------------------------------------------------------------
# Queries
# ---------------------------------------------------------------------------


def owner_filter(username: str) -> str:
    quoted = '"' + username.replace("\\", "\\\\").replace('"', '\\"') + '"'
    return f"tags.{TAG_USER} = {quoted}"


async def search_traces(
    *,
    username: str | None,
    days: int = 7,
    limit: int = 50,
    page_token: str | None = None,
) -> tuple[list[dict[str, Any]], str | None]:
    """Traces owned by *username* inside the window, newest first.

    ``username=None`` means "every account" and is only used for the admin
    roll-up; the account is never taken from a client parameter for a normal
    user (see the router).
    """

    exp_id = await experiment_id()
    if not exp_id:
        return [], None

    payload: dict[str, Any] = {
        "locations": [
            {"type": "MLFLOW_EXPERIMENT", "mlflow_experiment": {"experiment_id": exp_id}}
        ],
        "max_results": max(1, min(limit, 1000)),
    }
    if username:
        payload["filter"] = owner_filter(username)
    if page_token:
        payload["page_token"] = page_token

    try:
        async with _client() as client:
            response = await client.post("/api/3.0/mlflow/traces/search", json=payload)
            if response.status_code != 200:
                logger.warning("trace search failed: HTTP %s %s", response.status_code, response.text[:200])
                raise MLflowUnavailable(f"trace search failed with HTTP {response.status_code}")
            body = response.json() or {}
    except httpx.HTTPError as exc:
        raise MLflowUnavailable(str(exc)) from exc

    raw = body.get("traces") or []
    traces = [normalize_trace(item) for item in raw if isinstance(item, dict)]

    if days > 0:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).timestamp() * 1000
        traces = [t for t in traces if not t["timestamp_ms"] or t["timestamp_ms"] >= cutoff]

    return traces, body.get("next_page_token")


async def get_trace(trace_id: str, *, username: str | None = None) -> dict[str, Any] | None:
    """One trace with its spans; ``None`` when absent or owned by someone else."""

    if not trace_id.startswith("tr-"):
        return None
    exp_id = await experiment_id()
    if not exp_id:
        return None

    try:
        async with _client() as client:
            # GET with repeated query params: this is the shape the MLflow server
            # exposes for batchGet (a POST returns 405 on OSS MLflow 3.x).
            response = await client.get(
                "/api/3.0/mlflow/traces/batchGet", params=[("trace_ids", trace_id)]
            )
            if response.status_code == 404:
                return None
            if response.status_code != 200:
                logger.warning("trace fetch failed: HTTP %s", response.status_code)
                raise MLflowUnavailable(f"trace fetch failed with HTTP {response.status_code}")
            items = (response.json() or {}).get("traces") or []
    except httpx.HTTPError as exc:
        raise MLflowUnavailable(str(exc)) from exc

    if not items:
        return None
    item = items[0]
    trace = normalize_trace(item)
    if username is not None and trace["user"] != username:
        return None
    spans = [normalize_span(span) for span in item.get("spans") or [] if isinstance(span, dict)]
    trace["spans"] = _with_depth(spans)
    return trace


def _with_depth(spans: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_id = {span["span_id"]: span for span in spans if span["span_id"]}
    for span in spans:
        depth = 0
        parent = span.get("parent_id")
        seen = 0
        while parent and parent in by_id and seen < 32:
            depth += 1
            parent = by_id[parent].get("parent_id")
            seen += 1
        span["depth"] = depth
    return spans


def summarize(traces: list[dict[str, Any]]) -> dict[str, Any]:
    """Aggregate a result page into the numbers the page shows on top."""

    calls = len(traces)
    errors = sum(1 for trace in traces if trace.get("state") == "ERROR")
    durations = [t["duration_ms"] for t in traces if t.get("duration_ms") is not None]
    tokens_in = sum((t.get("tokens") or {}).get("input", 0) for t in traces)
    tokens_out = sum((t.get("tokens") or {}).get("output", 0) for t in traces)
    tokens_total = sum((t.get("tokens") or {}).get("total", 0) for t in traces) or (tokens_in + tokens_out)

    buckets: dict[str, dict[str, Any]] = {}
    accounts: dict[str, int] = {}
    for trace in traces:
        stamp = trace.get("timestamp_ms")
        key = (
            datetime.fromtimestamp(stamp / 1000, tz=timezone.utc).strftime("%Y-%m-%d")
            if stamp
            else "unknown"
        )
        bucket = buckets.setdefault(key, {"date": key, "calls": 0, "errors": 0, "tokens": 0})
        bucket["calls"] += 1
        bucket["errors"] += 1 if trace.get("state") == "ERROR" else 0
        bucket["tokens"] += (trace.get("tokens") or {}).get("total", 0)
        if trace.get("user"):
            accounts[trace["user"]] = accounts.get(trace["user"], 0) + 1

    durations.sort()
    return {
        "calls": calls,
        "errors": errors,
        "error_rate": round(errors / calls, 4) if calls else 0.0,
        "latency_avg_ms": round(sum(durations) / len(durations), 1) if durations else None,
        "latency_p95_ms": round(durations[int(len(durations) * 0.95) - 1], 1) if durations else None,
        "tokens_input": tokens_in,
        "tokens_output": tokens_out,
        "tokens_total": tokens_total,
        "series": [buckets[key] for key in sorted(buckets)],
        "accounts": sorted(
            ({"user": user, "calls": count} for user, count in accounts.items()),
            key=lambda item: item["calls"],
            reverse=True,
        )[:10],
    }


def sso_ticket(username: str, role: str, user_id: str = "", *, ttl_seconds: int = 120) -> str | None:
    """Short-lived Potens JWT used to open the MLflow console without a re-login.

    Signed with the same secret the gateway verifies, so the console honours the
    account that is already signed in.  Returns ``None`` when the deployment
    uses an external identity provider (PocketBase), where no local secret
    exists — the UI then simply hides the hand-off button.
    """

    from deeptutor.services import auth as auth_service

    secret = getattr(auth_service, "AUTH_SECRET", "")
    if not secret:
        return None
    try:
        from jose import jwt

        now = int(time.time())
        return jwt.encode(
            {
                "sub": username,
                "role": role,
                "uid": user_id,
                "iat": now,
                "exp": now + ttl_seconds,
                "iss": "potens-mlflow-sso",
            },
            secret,
            algorithm="HS256",
        )
    except Exception as exc:  # pragma: no cover - jose always ships
        logger.warning("could not mint MLflow SSO ticket: %s", exc)
        return None
