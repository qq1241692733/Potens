"""Ownership rules of the observability API.

The important one: a normal account's request must never be able to name another
account. Admins may, because cross-account reading is what the role is for.
"""

from __future__ import annotations

import pytest

from deeptutor.api.routers import observability as router_module
from deeptutor.multi_user.context import reset_current_user, set_current_user
from deeptutor.multi_user.models import CurrentUser
from deeptutor.multi_user.paths import scope_for_user


def _user(username: str, role: str = "user") -> CurrentUser:
    return CurrentUser(
        id=f"u_{username}",
        username=username,
        role=role,  # type: ignore[arg-type]
        scope=scope_for_user(f"u_{username}", is_admin=role == "admin"),
    )


@pytest.fixture()
def captured(monkeypatch):
    calls: list[dict] = []

    async def fake_search(**kwargs):
        calls.append(kwargs)
        return [], None

    monkeypatch.setenv("DEEPTUTOR_MLFLOW_SERVER_URL", "http://mlflow.test:5000")
    monkeypatch.setattr(router_module.mlflow, "search_traces", fake_search)
    return calls


def _run(coro):
    import asyncio

    return asyncio.run(coro)


def test_normal_user_is_pinned_to_own_account(captured):
    token = set_current_user(_user("alice"))
    try:
        _run(router_module.observability_traces(days=7, limit=10, page_token=None, user="bob"))
    finally:
        reset_current_user(token)
    assert captured[-1]["username"] == "alice"


def test_normal_user_cannot_request_all_accounts(captured):
    token = set_current_user(_user("alice"))
    try:
        _run(router_module.observability_traces(days=7, limit=10, page_token=None, user="*"))
    finally:
        reset_current_user(token)
    assert captured[-1]["username"] == "alice"


def test_admin_may_switch_account(captured):
    token = set_current_user(_user("admin", role="admin"))
    try:
        _run(router_module.observability_traces(days=7, limit=10, page_token=None, user="bob"))
        _run(router_module.observability_traces(days=7, limit=10, page_token=None, user="*"))
    finally:
        reset_current_user(token)
    assert captured[0]["username"] == "bob"
    # "*" means "no owner filter": the roll-up across accounts.
    assert captured[1]["username"] is None


def test_owner_field_is_reported_back(captured):
    token = set_current_user(_user("alice"))
    try:
        result = _run(
            router_module.observability_traces(days=7, limit=10, page_token=None, user=None)
        )
    finally:
        reset_current_user(token)
    assert result["owner"] == "alice"
    assert result["enabled"] is True


@pytest.mark.asyncio
async def test_accounts_endpoint_is_admin_only():
    from fastapi import HTTPException

    token = set_current_user(_user("alice"))
    try:
        with pytest.raises(HTTPException) as exc:
            await router_module.observability_accounts()
    finally:
        reset_current_user(token)
    assert exc.value.status_code == 403


@pytest.mark.asyncio
async def test_handoff_requires_public_url(monkeypatch):
    from fastapi import HTTPException

    monkeypatch.delenv("POTENS_MLFLOW_PUBLIC_URL", raising=False)
    token = set_current_user(_user("alice"))
    try:
        with pytest.raises(HTTPException) as exc:
            await router_module.observability_handoff()
    finally:
        reset_current_user(token)
    assert exc.value.status_code == 409
