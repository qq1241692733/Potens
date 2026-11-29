"""Tenant scoping over the MLflow REST surface.

MLflow OSS has no notion of a user, so "multi-user MLflow" here means the
gateway enforces a per-account view over the same server:

* **Write** — every trace created by a *user* credential is stamped with that
  account; a trace created by the *service* credential keeps the account the
  in-process hook resolved (``potens_user``), defaulting to ``unknown`` so an
  unattributed trace is visible instead of silently mixed in.
* **Read** — a non-admin caller may only see the tracing experiment, and every
  trace query is forced to ``tags.potens_user = "<their name>"``.  Detail,
  batch-get and experiments endpoints are filtered the same way, so a guessed
  trace id returns 404 rather than someone else's prompt.

Admin callers pass through untouched: someone has to be able to read across
accounts, and that is what the admin role means here.

The functions are pure (bytes/dicts in, bytes/dicts out) so they can be unit
tested without a server.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any
from urllib.parse import parse_qs, urlencode

from .identity import Identity

logger = logging.getLogger("mlflow-gateway.policy")

TAG_USER = "potens_user"
TAG_USER_ID = "potens_user_id"
TAG_ROLE = "potens_role"
METADATA_USER = "mlflow.trace.user"

_ROUTE_RE = re.compile(r"/mlflow(/.*)$")
_TRACE_ID_RE = re.compile(r"/traces/(tr-[A-Za-z0-9]+)")

# Endpoints that mutate the store beyond "record a trace".  A plain user has no
# business with any of them; keeping the list explicit beats guessing later.
# Reads we do not expose at all: the model registry and job APIs are unrelated
# to tracing. Runs are readable but filtered to empty (see filter_response) —
# blocking them would break the console's experiment page for no benefit.
_READ_DENY = ("/registered-models", "/model-versions", "/jobs", "/gateway")
# Writes beyond trace recording.
_WRITE_DENY = ("/runs", "/registered-models", "/model-versions", "/jobs", "/gateway")


class ScopeError(ValueError):
    """A request that cannot be scoped safely and must be rejected (400)."""


def route_of(path: str) -> str:
    """``/ajax-api/3.0/mlflow/traces/search`` → ``/traces/search``."""

    match = _ROUTE_RE.search(path)
    return match.group(1) if match else path


def trace_id_of(path: str) -> str | None:
    match = _TRACE_ID_RE.search(path)
    return match.group(1) if match else None


def _quote(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def owner_filter(username: str) -> str:
    return f"tags.{TAG_USER} = {_quote(username)}"


def _combine_filter(existing: str | None, extra: str) -> str:
    existing = (existing or "").strip()
    if not existing:
        return extra
    return f"({existing}) and ({extra})"


def _as_json(body: bytes) -> dict[str, Any] | None:
    if not body:
        return None
    try:
        payload = json.loads(body)
    except (ValueError, UnicodeDecodeError):
        return None
    return payload if isinstance(payload, dict) else None


def _trace_info(payload: dict[str, Any]) -> dict[str, Any] | None:
    """Find the ``trace_info`` object in a v2 or v3 create payload."""

    candidates: list[Any] = [payload.get("trace_info")]
    trace = payload.get("trace")
    if isinstance(trace, dict):
        candidates.append(trace.get("trace_info"))
    for candidate in candidates:
        if isinstance(candidate, dict):
            return candidate
    return None


def _stamp(tags: dict[str, Any], metadata: dict[str, Any], identity: Identity) -> bool:
    """Apply identity to a trace payload. Returns True when it changed."""

    changed = False
    desired = {TAG_USER: identity.username, TAG_ROLE: identity.role}
    if identity.user_id:
        desired[TAG_USER_ID] = identity.user_id
    for key, value in desired.items():
        if tags.get(key) != value:
            tags[key] = value
            changed = True
    if metadata.get(METADATA_USER) != identity.username:
        metadata[METADATA_USER] = identity.username
        changed = True
    return changed


def stamp_trace_creation(body: bytes, identity: Identity) -> bytes:
    """Force account attribution onto a trace-creation request.

    For the service credential this is a *fill-in*, not an override: the hook in
    the backend already resolved the account from the request context.  For a
    user credential it is an override — a client cannot post a trace as someone
    else.
    """

    payload = _as_json(body)
    if payload is None:
        return body
    info = _trace_info(payload)
    if info is None:
        return body

    tags = info.get("tags")
    metadata = info.get("trace_metadata") or info.get("request_metadata")
    if not isinstance(tags, dict):
        tags = {}
        info["tags"] = tags
    if not isinstance(metadata, dict):
        metadata = {}
        if "request_metadata" in info:
            info["request_metadata"] = metadata
        else:
            info["trace_metadata"] = metadata

    if identity.is_service:
        if not tags.get(TAG_USER):
            tags[TAG_USER] = "unknown"
            logger.warning("trace created without potens_user; attributed to 'unknown'")
        tags.setdefault(TAG_ROLE, "service")
    else:
        _stamp(tags, metadata, identity)
    return json.dumps(payload, separators=(",", ":")).encode("utf-8")


def _is_trace_artifact(path: str) -> bool:
    """True for trace payload/attachment uploads inside the artifact store."""

    return "/mlflow-artifacts/" in path and "/traces/" in path and "/artifacts/" in path


def authorize(identity: Identity, method: str, path: str) -> str | None:
    """Return a denial reason, or ``None`` when the request may proceed."""

    if identity.is_admin:
        return None

    method = method.upper()
    route = route_of(path)

    if identity.is_service:
        if method in {"DELETE", "PUT"}:
            # Trace payloads are written as artifacts under
            # /api/2.0/mlflow-artifacts/artifacts/<exp>/traces/<trace_id>/artifacts/...
            # and the SDK *replaces* them (PUT) when it retries or flushes a
            # buffered trace. That is ordinary tracing traffic, not a mutation
            # of recorded objects, so it is the one write the service
            # credential is allowed to make.
            if method == "PUT" and _is_trace_artifact(path):
                return None
            return "service credential may not delete or replace MLflow objects"
        return None

    if method in {"GET", "HEAD", "OPTIONS"}:
        if route.startswith(_READ_DENY):
            return "this account may not browse the model registry"
        return None

    # Read-shaped POSTs. The console uses POST for searches in some versions,
    # and both are filtered afterwards; refusing them would blank its lists.
    if route.startswith("/experiments/search") or route.startswith("/runs/search"):
        return None

    if any(route.startswith(prefix) for prefix in _WRITE_DENY):
        return "this account may not modify runs or the model registry"
    if route.startswith("/experiments") and method != "GET":
        return "this account may not create or modify experiments"
    if route.startswith("/traces"):
        # Trace-scoped mutations (tags, assessments) are additionally checked
        # for ownership by the proxy before they are forwarded.
        return None
    return "this account has read-only access to MLflow"


def rewrite_query(path: str, query: str, identity: Identity, experiment_ids: set[str]) -> str | None:
    """Scope GET queries (experiment lookups) to the account's experiment.

    Returns ``None`` when the request must be refused (an experiment the caller
    may not read), so the proxy can answer 403 instead of forwarding a marker
    the MLflow client would not understand.
    """

    if identity.is_admin or identity.is_service or not query:
        return query
    params = parse_qs(query, keep_blank_values=True)
    route = route_of(path)

    if route.startswith("/experiments"):
        if "experiment_id" in params and params["experiment_id"]:
            if params["experiment_id"][0] not in experiment_ids:
                return None
        if "experiment_name" in params and params["experiment_name"]:
            if not _experiment_name_allowed(params["experiment_name"][0]):
                return None
    return urlencode(params, doseq=True)


def _experiment_name_allowed(name: str) -> bool:
    import os

    allowed = os.environ.get("POTENS_MLFLOW_EXPERIMENT", "potens")
    return name in {allowed, "potens"}


def rewrite_request_body(
    path: str,
    method: str,
    body: bytes,
    identity: Identity,
    experiment_ids: set[str],
) -> bytes:
    """Scope POST bodies: force the owner filter, stamp trace creation."""

    route = route_of(path)
    method = method.upper()

    if route in {"/traces", "/traces/"} and method == "POST":
        return stamp_trace_creation(body, identity)

    if route == "/traces/search" and method == "POST":
        if identity.is_admin:
            return body
        payload = _as_json(body)
        if payload is None:
            # An unparsable search cannot be scoped, so it must not reach the
            # server: "fail closed" is the only safe direction here.
            raise ScopeError("trace search body must be a JSON object")
        payload["filter"] = _combine_filter(payload.get("filter"), owner_filter(identity.username))
        locations = payload.get("locations")
        if isinstance(locations, list) and experiment_ids:
            scoped = [
                item
                for item in locations
                if _location_experiment_id(item) in experiment_ids
            ]
            payload["locations"] = scoped or _locations_for(experiment_ids)
        try:
            cap = int(payload.get("max_results") or 100)
        except (TypeError, ValueError):
            cap = 100
        payload["max_results"] = max(1, min(cap, 1000))
        return json.dumps(payload, separators=(",", ":")).encode("utf-8")

    if route.startswith("/experiments/search") and method == "POST":
        # The Ajax UI uses POST for experiment search in some versions; the
        # response filter below does the real work.
        return body

    return body


def _location_experiment_id(item: Any) -> str | None:
    if not isinstance(item, dict):
        return None
    experiment = item.get("mlflow_experiment")
    if isinstance(experiment, dict):
        value = experiment.get("experiment_id")
        return str(value) if value is not None else None
    return None


def _locations_for(experiment_ids: set[str]) -> list[dict[str, Any]]:
    return [
        {"type": "MLFLOW_EXPERIMENT", "mlflow_experiment": {"experiment_id": exp_id}}
        for exp_id in sorted(experiment_ids)
    ]


def filter_response(
    path: str,
    payload: Any,
    identity: Identity,
    experiment_ids: set[str],
) -> Any:
    """Filter out other tenants' data from a JSON response."""

    if identity.is_admin or identity.is_service or not isinstance(payload, (dict, list)):
        return payload
    route = route_of(path)

    if route.startswith("/experiments/search") and isinstance(payload, dict):
        experiments = payload.get("experiments")
        if isinstance(experiments, list):
            if experiment_ids:
                payload["experiments"] = [
                    item
                    for item in experiments
                    if str(item.get("experiment_id")) in experiment_ids
                ]
            else:
                payload["experiments"] = [
                    item for item in experiments if _experiment_name_allowed(str(item.get("name") or ""))
                ]
        return payload

    if route.startswith("/experiments/get") and isinstance(payload, dict):
        experiment = payload.get("experiment")
        if isinstance(experiment, dict):
            if experiment_ids and str(experiment.get("experiment_id")) not in experiment_ids:
                return {"experiment": None}
        return payload

    if route.startswith("/runs/search") and isinstance(payload, dict):
        payload["runs"] = []
        payload.pop("next_page_token", None)
        return payload

    if route.startswith("/traces/batchGet") and isinstance(payload, dict):
        traces = payload.get("traces")
        if isinstance(traces, list):
            payload["traces"] = [t for t in traces if _trace_owner(t) == identity.username]
        else:
            payload["traces"] = []
        return payload

    if route.startswith("/traces/search") and isinstance(payload, dict):
        traces = payload.get("traces")
        if isinstance(traces, list):
            payload["traces"] = [t for t in traces if _trace_owner(t) == identity.username]
        else:
            # Nothing matched: MLflow omits the key entirely, and the console
            # then dereferences `data.traces` on undefined and fails to render.
            # Give it an empty list instead.
            payload["traces"] = []
        return payload

    return payload


def _trace_owner(trace: Any) -> str | None:
    """Read the owner tag from a v2/v3 trace payload."""

    if not isinstance(trace, dict):
        return None
    info = trace.get("trace_info") if isinstance(trace.get("trace_info"), dict) else trace
    tags = info.get("tags")
    if isinstance(tags, dict):
        value = tags.get(TAG_USER)
        return str(value) if value else None
    if isinstance(tags, list):
        for item in tags:
            if isinstance(item, dict) and item.get("key") == TAG_USER:
                return str(item.get("value") or "") or None
    return None


def trace_owner_of_payload(payload: Any) -> str | None:
    """Owner of a single-trace response (``{"trace": {...}}`` or bare info)."""

    if not isinstance(payload, dict):
        return None
    trace = payload.get("trace")
    if isinstance(trace, dict):
        return _trace_owner(trace)
    return _trace_owner(payload)
