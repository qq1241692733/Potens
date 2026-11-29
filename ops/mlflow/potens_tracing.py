"""Per-account attribution for MLflow traces — no Potens source changes.

Loaded by ``sitecustomize.py`` at interpreter start (see that file for how the
module reaches ``/app``).  Its single job: make every trace carry the account
that caused it, so a multi-user deployment can be read per user.

Why a monkeypatch instead of ``mlflow.tracing.context(user=...)``
----------------------------------------------------------------
``context()`` is documented, but it only applies to traces started inside the
``with`` block by MLflow's own ``start_span`` helpers.  Potens never calls
those: its traces come from ``mlflow.openai.autolog()`` / ``anthropic.autolog()``,
which build ``TraceInfo`` inside the span processor.  Entering a context per
request would also need a request hook, i.e. business-code changes.

So we patch the one place every autolog trace must pass through —
``BaseMlflowSpanProcessor._get_basic_trace_metadata`` / ``_get_basic_trace_tags``
— which runs synchronously in the *originating* context (the asyncio task that
issued the LLM call).  ContextVars therefore resolve to the right account, and
the values travel with the in-memory trace even when the upload happens later
on the async-export worker thread.

Attribution fields (all written on trace creation)
--------------------------------------------------
metadata:
    ``mlflow.trace.user``        account username — the *end user* of the call
    ``mlflow.trace.session``     Potens chat session id (MLflow "Sessions" tab)
tags:
    ``potens_user``              username — the field the gateway scopes on
    ``potens_user_id``           stable account id (``u_<hex>``)
    ``potens_role``              ``admin`` / ``user``
    ``potens_session``           chat session id
    ``potens_turn``              turn id
    ``potens_source``            capability/source that issued the call

Note on ``mlflow.user`` vs ``mlflow.trace.user``: MLflow uses ``mlflow.user``
for "who created the trace" (the developer/system account — the OS user, or the
tracking username when the SDK authenticates), and ``mlflow.trace.user`` for
"who the request was for".  Attribution therefore goes into
``mlflow.trace.user`` (plus our own tags); overriding ``mlflow.user`` is both
impossible (MLflow rewrites it) and wrong by its own definition.

Identity resolution order
-------------------------
1. ``POTENS_TRACE_USER`` environment variable — an explicit override for
   cron jobs, CLI runs and subprocesses, which have no ContextVar.
2. ``deeptutor.multi_user.context`` current user — the request's account.
3. ``POTENS_TRACE_DEFAULT_USER`` (default ``system``) — an unattended call.

Failure policy: never raise.  A broken hook must not break chat or the app.
"""

from __future__ import annotations

from dataclasses import dataclass
import functools
import logging
import os
import sys
import threading

logger = logging.getLogger("potens.mlflow")

TAG_USER = "potens_user"
TAG_USER_ID = "potens_user_id"
TAG_ROLE = "potens_role"
TAG_SESSION = "potens_session"
TAG_TURN = "potens_turn"
TAG_SOURCE = "potens_source"

METADATA_USER = "mlflow.trace.user"
METADATA_SESSION = "mlflow.trace.session"

_TRUE = {"1", "true", "yes", "on"}

_installed = False
_install_lock = threading.Lock()
_warned: set[str] = set()


def _warn_once(key: str, message: str) -> None:
    if key in _warned:
        return
    _warned.add(key)
    print(f"[observability] {message}", file=sys.stderr)


@dataclass(frozen=True, slots=True)
class Identity:
    """Who a trace belongs to."""

    username: str
    user_id: str = ""
    role: str = "user"
    session_id: str = ""
    turn_id: str = ""
    source: str = ""

    def tags(self) -> dict[str, str]:
        tags = {TAG_USER: self.username, TAG_ROLE: self.role}
        if self.user_id:
            tags[TAG_USER_ID] = self.user_id
        if self.session_id:
            tags[TAG_SESSION] = self.session_id
        if self.turn_id:
            tags[TAG_TURN] = self.turn_id
        if self.source:
            tags[TAG_SOURCE] = self.source
        return tags

    def metadata(self) -> dict[str, str]:
        metadata = {METADATA_USER: self.username}
        # MLflow caps the session id at 250 characters; a Potens session id is
        # a short uuid, so this is only a guard against a malformed value.
        if self.session_id:
            metadata[METADATA_SESSION] = self.session_id[:250]
        return metadata


def _turn_context() -> tuple[str, str, str]:
    """Best-effort ``(session_id, turn_id, source)`` from the usage collector."""

    try:
        from deeptutor.services.llm.metrics import current_usage

        usage = current_usage.get()
    except Exception:  # pragma: no cover - import path differs in tests
        return "", "", ""
    if usage is None:
        return "", "", ""
    return (
        str(getattr(usage, "session_id", "") or ""),
        str(getattr(usage, "turn_id", "") or ""),
        str(getattr(usage, "source", "") or ""),
    )


def _request_user() -> tuple[str, str, str] | None:
    try:
        from deeptutor.multi_user.context import get_current_user_or_none

        user = get_current_user_or_none()
    except Exception:
        return None
    if user is None:
        return None
    return (
        str(getattr(user, "username", "") or ""),
        str(getattr(user, "id", "") or ""),
        str(getattr(user, "role", "user") or "user"),
    )


def resolve_identity() -> Identity:
    """Resolve the account for the trace being created right now."""

    session_id, turn_id, source = _turn_context()

    override = os.environ.get("POTENS_TRACE_USER", "").strip()
    if override:
        return Identity(
            username=override,
            user_id=os.environ.get("POTENS_TRACE_USER_ID", "").strip(),
            role=os.environ.get("POTENS_TRACE_ROLE", "user").strip() or "user",
            session_id=session_id,
            turn_id=turn_id,
            source=source,
        )

    resolved = _request_user()
    if resolved is not None and resolved[0]:
        username, user_id, role = resolved
        return Identity(
            username=username,
            user_id=user_id,
            role=role or "user",
            session_id=session_id,
            turn_id=turn_id,
            source=source,
        )

    default = os.environ.get("POTENS_TRACE_DEFAULT_USER", "system").strip() or "system"
    return Identity(username=default, session_id=session_id, turn_id=turn_id, source=source)


def _patch_base_processor() -> bool:
    """Attach identity to every trace as it is created, in the caller's context."""

    try:
        from mlflow.tracing.processor.base_mlflow import BaseMlflowSpanProcessor as Base
    except Exception as exc:
        _warn_once(
            "import",
            f"mlflow trace processor not importable ({exc}); per-account tracing disabled.",
        )
        return False

    original_metadata = Base._get_basic_trace_metadata
    original_tags = Base._get_basic_trace_tags

    if getattr(original_metadata, "_potens_patched", False):
        return True

    @functools.wraps(original_metadata)
    def _get_basic_trace_metadata(self):  # type: ignore[no-untyped-def]
        metadata = original_metadata(self)
        try:
            identity = resolve_identity()
            # ``mlflow.trace.user`` is the end-user field. It is unset by
            # default, and the value the dashboard groups by; ``mlflow.user``
            # (developer/system) is owned by MLflow and left alone.
            metadata.update(identity.metadata())
        except Exception as exc:  # pragma: no cover - defensive
            _warn_once("metadata", f"trace identity metadata failed ({exc})")
        return metadata

    @functools.wraps(original_tags)
    def _get_basic_trace_tags(self, span):  # type: ignore[no-untyped-def]
        tags = original_tags(self, span)
        try:
            tags.update(resolve_identity().tags())
        except Exception as exc:  # pragma: no cover - defensive
            _warn_once("tags", f"trace identity tags failed ({exc})")
        return tags

    _get_basic_trace_metadata._potens_patched = True  # type: ignore[attr-defined]
    Base._get_basic_trace_metadata = _get_basic_trace_metadata  # type: ignore[method-assign]
    Base._get_basic_trace_tags = _get_basic_trace_tags  # type: ignore[method-assign]
    return True


def _patch_client_safety_net() -> None:
    """Second chance for trace types that bypass the processor patch."""

    try:
        from mlflow.tracing.client import TracingClient
    except Exception:
        return

    original = TracingClient.start_trace
    if getattr(original, "_potens_patched", False):
        return

    @functools.wraps(original)
    def start_trace(self, trace_info):  # type: ignore[no-untyped-def]
        try:
            identity = resolve_identity()
            tags = dict(getattr(trace_info, "tags", None) or {})
            metadata = dict(getattr(trace_info, "trace_metadata", None) or {})
            if TAG_USER not in tags:
                tags.update(identity.tags())
            if METADATA_USER not in metadata:
                metadata.update(identity.metadata())
            trace_info.tags = tags
            trace_info.trace_metadata = metadata
        except Exception as exc:  # pragma: no cover - defensive
            _warn_once("client", f"trace identity fallback failed ({exc})")
        return original(self, trace_info)

    start_trace._potens_patched = True  # type: ignore[attr-defined]
    TracingClient.start_trace = start_trace  # type: ignore[method-assign]


def install() -> bool:
    """Install the hooks. Safe to call more than once, from any thread."""

    global _installed
    if os.environ.get("POTENS_TRACE_ATTRIBUTION", "true").strip().lower() not in _TRUE:
        return False

    with _install_lock:
        if _installed:
            return True
        if not _patch_base_processor():
            return False
        _patch_client_safety_net()
        _installed = True

    identity = resolve_identity()
    print(
        f"[observability] per-account tracing enabled "
        f"(identity is resolved per trace; now: user={identity.username!r} role={identity.role!r})",
        file=sys.stderr,
    )
    return True


def describe() -> dict[str, str]:
    """Diagnostics for the health endpoint / CLI (no side effects)."""

    identity = resolve_identity()
    return {
        "installed": "true" if _installed else "false",
        "user": identity.username,
        "role": identity.role,
        "session": identity.session_id,
        "source": identity.source,
    }
