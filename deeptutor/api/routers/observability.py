"""Per-account LLM call observability, backed by MLflow traces.

The console at ``/observability`` reads through these endpoints instead of
talking to MLflow: one login, one account model, and no tracking URL exposed to
the browser.

Ownership rule
--------------
A normal account can only ask for its own traces.  ``user`` is accepted from the
query string **only** for admins; for everyone else it is ignored and replaced
with the authenticated username, so a crafted request cannot read a colleague's
prompts.  Admins can also pass ``user=*`` for the roll-up across all accounts.

Nothing here writes traces — the SDK inside the backend does that.  These
endpoints only read, and degrade to ``enabled: false`` when MLflow is not
configured, so the page can explain the state instead of failing.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, HTTPException, Query, status

from deeptutor.multi_user.context import get_current_user
from deeptutor.services.observability import client as mlflow

logger = logging.getLogger(__name__)

router = APIRouter()

ALL_ACCOUNTS = "*"


def _viewer() -> tuple[str, str, bool]:
    user = get_current_user()
    return str(user.username), str(user.role), str(user.id)


def _resolve_owner(requested: str | None) -> tuple[str | None, bool]:
    """Return ``(owner_filter, all_accounts)`` for the authenticated caller."""

    username, role, _ = _viewer()
    if role != "admin":
        return username, False
    requested = (requested or "").strip()
    if requested == ALL_ACCOUNTS:
        return None, True
    return (requested or username), False


def _unavailable(exc: Exception) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=f"MLflow tracing is not reachable: {exc}",
    )


@router.get("/status")
async def observability_status() -> dict[str, Any]:
    username, role, _ = _viewer()
    snapshot = mlflow.settings_snapshot()
    return {
        **snapshot,
        "user": username,
        "role": role,
        "can_view_all": role == "admin",
        "sso_available": mlflow.sso_ticket(username, role) is not None,
    }


@router.get("/accounts")
async def observability_accounts() -> dict[str, Any]:
    """Account list for the admin selector (never exposed to normal users)."""

    _, role, _ = _viewer()
    if role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="admin only")
    from deeptutor.services.auth import list_users

    return {"accounts": [u.get("username") for u in list_users() if u.get("username")]}


@router.get("/traces")
async def observability_traces(
    days: int = Query(7, ge=1, le=365),
    limit: int = Query(50, ge=1, le=200),
    page_token: str | None = None,
    user: str | None = None,
) -> dict[str, Any]:
    if not mlflow.enabled():
        return {
            "enabled": False,
            "traces": [],
            "summary": mlflow.summarize([]),
            "next_page_token": None,
        }
    owner, all_accounts = _resolve_owner(user)
    try:
        traces, next_token = await mlflow.search_traces(
            username=owner, days=days, limit=limit, page_token=page_token
        )
    except mlflow.MLflowUnavailable as exc:
        raise _unavailable(exc) from exc
    return {
        "enabled": True,
        "window_days": days,
        "owner": ALL_ACCOUNTS if all_accounts else owner,
        "summary": mlflow.summarize(traces),
        "traces": traces,
        "next_page_token": next_token,
        "experiment": mlflow.experiment_name(),
    }


@router.get("/summary")
async def observability_summary(
    days: int = Query(7, ge=1, le=365),
    user: str | None = None,
) -> dict[str, Any]:
    if not mlflow.enabled():
        return {"enabled": False, "summary": mlflow.summarize([])}
    owner, all_accounts = _resolve_owner(user)
    try:
        traces, _ = await mlflow.search_traces(username=owner, days=days, limit=1000)
    except mlflow.MLflowUnavailable as exc:
        raise _unavailable(exc) from exc
    return {
        "enabled": True,
        "window_days": days,
        "owner": ALL_ACCOUNTS if all_accounts else owner,
        "summary": mlflow.summarize(traces),
    }


@router.get("/traces/{trace_id}")
async def observability_trace(trace_id: str) -> dict[str, Any]:
    if not mlflow.enabled():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="MLflow is not configured")
    username, role, _ = _viewer()
    try:
        trace = await mlflow.get_trace(trace_id, username=None if role == "admin" else username)
    except mlflow.MLflowUnavailable as exc:
        raise _unavailable(exc) from exc
    if trace is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="trace not found")
    return {"trace": trace}


@router.get("/handoff")
async def observability_handoff(next_path: str = "/") -> dict[str, Any]:
    """Single sign-on link into the MLflow console for the current account."""

    username, role, user_id = _viewer()
    base = mlflow.public_url()
    if not base:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="POTENS_MLFLOW_PUBLIC_URL is not configured on this deployment",
        )
    ticket = mlflow.sso_ticket(username, role, user_id)
    if ticket is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="SSO is unavailable (external identity provider in use)",
        )
    from urllib.parse import quote

    target = next_path if next_path.startswith("/") else "/"
    return {"url": f"{base}/sso?t={quote(ticket)}&next={quote(target, safe='/')}"}
