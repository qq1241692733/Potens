"""Unit tests for the MLflow identity gateway.

Covers the two modules that decide who may see what:

* ``identity`` — shared account verification against Potens' own files
* ``policy``   — request stamping / scoping and response filtering

No network: the proxy itself is exercised by ``ops/mlflow/tests/e2e_local.py``.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
from pathlib import Path
import time

import bcrypt
import pytest

from ops.mlflow.gateway import policy
from ops.mlflow.gateway.identity import Identity, IdentityStore


def _hash(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=4)).decode()


@pytest.fixture()
def auth_files(tmp_path: Path) -> dict[str, Path]:
    auth_dir = tmp_path / "system" / "auth"
    auth_dir.mkdir(parents=True)
    secret = "unit-test-secret"
    (auth_dir / "auth_secret").write_text(secret, encoding="utf-8")
    users = {
        "alice": {"id": "u_alice", "hash": _hash("alice-pw"), "role": "user"},
        "bob": {"id": "u_bob", "hash": _hash("bob-pw"), "role": "user", "disabled": True},
    }
    (auth_dir / "users.json").write_text(json.dumps(users), encoding="utf-8")
    settings = tmp_path / "settings" / "auth.json"
    settings.parent.mkdir(parents=True)
    settings.write_text(
        json.dumps(
            {
                "enabled": True,
                "username": "admin",
                "password_hash": _hash("admin-pw"),
                "max_users": 3,
            }
        ),
        encoding="utf-8",
    )
    return {"auth_dir": auth_dir, "settings": settings, "secret": secret}


def _store(files: dict[str, Path], **kwargs) -> IdentityStore:
    return IdentityStore(
        auth_dir=files["auth_dir"],
        settings_file=files["settings"],
        service_user="svc-deeptutor",
        service_token="service-token",
        session_hours=1,
        **kwargs,
    )


def _jwt(secret: str, **claims) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {"sub": "alice", "role": "user", "uid": "u_alice", "exp": int(time.time()) + 300}
    payload.update(claims)

    def enc(value: dict) -> str:
        return base64.urlsafe_b64encode(json.dumps(value).encode()).rstrip(b"=").decode()

    body = f"{enc(header)}.{enc(payload)}"
    signature = hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest()
    return f"{body}.{base64.urlsafe_b64encode(signature).rstrip(b'=').decode()}"


# ---------------------------------------------------------------------------
# identity
# ---------------------------------------------------------------------------


def test_password_login_and_bootstrap_admin(auth_files):
    store = _store(auth_files)
    assert store.auth_enabled() is True

    alice = store.verify_credentials("alice", "alice-pw")
    assert alice is not None
    assert (alice.username, alice.user_id, alice.role) == ("alice", "u_alice", "user")

    assert store.verify_credentials("alice", "wrong") is None
    assert store.verify_credentials("nobody", "any") is None

    # disabled accounts cannot log in even with the right password
    assert store.verify_credentials("bob", "bob-pw") is None

    # the bootstrap administrator lives in auth.json, not users.json
    admin = store.verify_credentials("admin", "admin-pw")
    assert admin is not None and admin.is_admin


def test_users_file_changes_are_picked_up(auth_files):
    store = _store(auth_files)
    assert store.verify_credentials("carol", "carol-pw") is None

    users_path = Path(auth_files["auth_dir"]) / "users.json"
    users = json.loads(users_path.read_text(encoding="utf-8"))
    users["carol"] = {"id": "u_carol", "hash": _hash("carol-pw"), "role": "user"}
    users_path.write_text(json.dumps(users), encoding="utf-8")

    carol = store.verify_credentials("carol", "carol-pw")
    assert carol is not None and carol.user_id == "u_carol"


def test_jwt_login_matches_potens_token_format(auth_files):
    store = _store(auth_files)
    token = _jwt(auth_files["secret"])
    identity = store.verify_jwt(token)
    assert identity is not None
    assert (identity.username, identity.user_id, identity.role, identity.via) == (
        "alice",
        "u_alice",
        "user",
        "jwt",
    )

    tampered = token[:-2] + ("aa" if not token.endswith("aa") else "bb")
    assert store.verify_jwt(tampered) is None
    assert store.verify_jwt(_jwt("other-secret")) is None
    assert store.verify_jwt(_jwt(auth_files["secret"], exp=int(time.time()) - 10)) is None
    # disabled accounts cannot keep using an old token
    assert store.verify_jwt(_jwt(auth_files["secret"], sub="bob", uid="u_bob")) is None


def test_session_cookie_roundtrip(auth_files):
    store = _store(auth_files)
    identity = Identity(username="alice", user_id="u_alice", role="user", via="password")
    token = store.issue_session(identity)

    restored = store.read_session(token)
    assert restored is not None
    assert (restored.username, restored.user_id, restored.via) == ("alice", "u_alice", "session")

    body, signature = token.rsplit(".", 1)
    assert store.read_session(f"{body}.{signature[:-2]}zz") is None
    assert store.read_session("garbage") is None


def test_service_credentials(auth_files):
    store = _store(auth_files)
    service = store.verify_service_credentials("svc-deeptutor", "service-token")
    assert service is not None and service.is_service
    assert store.verify_service_credentials("svc-deeptutor", "nope") is None
    assert store.verify_service_credentials("alice", "service-token") is None
    # a service credential is not a user account
    assert store.verify_credentials("svc-deeptutor", "service-token") is None


# ---------------------------------------------------------------------------
# policy: routing
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("path", "expected"),
    [
        ("/api/3.0/mlflow/traces/search", "/traces/search"),
        ("/ajax-api/2.0/mlflow/experiments/search", "/experiments/search"),
        ("/v1/traces", "/v1/traces"),
        ("/static-files/index.js", "/static-files/index.js"),
    ],
)
def test_route_of(path, expected):
    assert policy.route_of(path) == expected


def test_trace_id_of():
    assert policy.trace_id_of("/api/3.0/mlflow/traces/tr-abc123/tags") == "tr-abc123"
    assert policy.trace_id_of("/api/3.0/mlflow/traces/search") is None


# ---------------------------------------------------------------------------
# policy: trace creation stamping
# ---------------------------------------------------------------------------


def _v3_body(tags: dict[str, str] | None = None) -> bytes:
    return json.dumps(
        {
            "trace": {
                "trace_info": {
                    "trace_id": "tr-1",
                    "request_time": "2026-01-01T00:00:00Z",
                    "tags": tags or {},
                    "trace_metadata": {"mlflow.user": "root"},
                },
                "data": {"spans": []},
            }
        }
    ).encode()


def test_user_stamp_overrides_client_identity():
    identity = Identity(username="alice", user_id="u_alice", role="user")
    body = policy.stamp_trace_creation(_v3_body({"potens_user": "bob"}), identity)
    info = json.loads(body)["trace"]["trace_info"]
    assert info["tags"][policy.TAG_USER] == "alice"
    assert info["tags"][policy.TAG_USER_ID] == "u_alice"
    assert info["trace_metadata"][policy.METADATA_USER] == "alice"


def test_service_stamp_keeps_hook_identity_but_fills_unknown():
    service = Identity(username="svc-deeptutor", role="service")
    kept = json.loads(policy.stamp_trace_creation(_v3_body({"potens_user": "bob"}), service))
    assert kept["trace"]["trace_info"]["tags"]["potens_user"] == "bob"

    filled = json.loads(policy.stamp_trace_creation(_v3_body(), service))
    assert filled["trace"]["trace_info"]["tags"]["potens_user"] == "unknown"


def test_v2_payload_is_supported():
    identity = Identity(username="alice", role="user")
    body = json.dumps({"trace_info": {"trace_id": "tr-2", "tags": {}}}).encode()
    stamped = json.loads(policy.stamp_trace_creation(body, identity))
    assert stamped["trace_info"]["tags"]["potens_user"] == "alice"


# ---------------------------------------------------------------------------
# policy: request scoping
# ---------------------------------------------------------------------------


def test_search_filter_is_forced_for_users():
    identity = Identity(username="alice", role="user")
    body = json.dumps(
        {
            "locations": [
                {"type": "MLFLOW_EXPERIMENT", "mlflow_experiment": {"experiment_id": "1"}},
                {"type": "MLFLOW_EXPERIMENT", "mlflow_experiment": {"experiment_id": "9"}},
            ],
            "filter": 'tags.env = "prod"',
            "max_results": 5000,
        }
    ).encode()
    rewritten = json.loads(
        policy.rewrite_request_body("/api/3.0/mlflow/traces/search", "POST", body, identity, {"1"})
    )
    assert rewritten["filter"] == '(tags.env = "prod") and (tags.potens_user = "alice")'
    assert rewritten["max_results"] == 1000
    assert [loc["mlflow_experiment"]["experiment_id"] for loc in rewritten["locations"]] == ["1"]


def test_search_without_filter_still_scoped():
    identity = Identity(username="alice", role="user")
    body = json.dumps({"locations": []}).encode()
    rewritten = json.loads(
        policy.rewrite_request_body("/api/3.0/mlflow/traces/search", "POST", body, identity, {"1"})
    )
    assert rewritten["filter"] == 'tags.potens_user = "alice"'
    assert rewritten["locations"][0]["mlflow_experiment"]["experiment_id"] == "1"


def test_unparsable_search_is_rejected():
    identity = Identity(username="alice", role="user")
    with pytest.raises(policy.ScopeError):
        policy.rewrite_request_body(
            "/api/3.0/mlflow/traces/search", "POST", b"not json", identity, {"1"}
        )


def test_admin_search_is_untouched():
    admin = Identity(username="admin", role="admin")
    body = json.dumps({"filter": 'tags.potens_user = "bob"'}).encode()
    assert policy.rewrite_request_body("/api/3.0/mlflow/traces/search", "POST", body, admin, {"1"}) == body


def test_query_scoping_for_experiments():
    identity = Identity(username="alice", role="user")
    # Denied experiments are refused outright instead of being rewritten to a
    # marker: the MLflow client would fail parsing that marker.
    assert (
        policy.rewrite_query("/api/2.0/mlflow/experiments/get", "experiment_id=9", identity, {"1"})
        is None
    )
    assert (
        policy.rewrite_query("/api/2.0/mlflow/experiments/get", "experiment_id=1", identity, {"1"})
        == "experiment_id=1"
    )
    assert (
        policy.rewrite_query(
            "/api/2.0/mlflow/experiments/get-by-name", "experiment_name=Default", identity, {"1"}
        )
        is None
    )
    # The service credential is the writer; it must be able to resolve the
    # experiment it just created.
    service = Identity(username="svc", role="service")
    assert (
        policy.rewrite_query("/api/2.0/mlflow/experiments/get", "experiment_id=9", service, set())
        == "experiment_id=9"
    )


# ---------------------------------------------------------------------------
# policy: response filtering
# ---------------------------------------------------------------------------


def test_experiment_list_filtered_to_tracing_experiment():
    identity = Identity(username="alice", role="user")
    payload = {
        "experiments": [
            {"experiment_id": "0", "name": "Default"},
            {"experiment_id": "1", "name": "potens"},
        ]
    }
    filtered = policy.filter_response("/api/2.0/mlflow/experiments/search", payload, identity, {"1"})
    assert [e["name"] for e in filtered["experiments"]] == ["potens"]


def test_batch_get_filters_foreign_traces():
    identity = Identity(username="alice", role="user")
    payload = {
        "traces": [
            {"trace_info": {"trace_id": "tr-1", "tags": {"potens_user": "alice"}}},
            {"trace_info": {"trace_id": "tr-2", "tags": {"potens_user": "bob"}}},
            {"trace_info": {"trace_id": "tr-3", "tags": []}},
        ]
    }
    filtered = policy.filter_response("/api/3.0/mlflow/traces/batchGet", payload, identity, {"1"})
    assert [t["trace_info"]["trace_id"] for t in filtered["traces"]] == ["tr-1"]


def test_run_search_is_empty_for_users():
    identity = Identity(username="alice", role="user")
    filtered = policy.filter_response("/api/2.0/mlflow/runs/search", {"runs": [{"x": 1}]}, identity, {"1"})
    assert filtered["runs"] == []


def test_trace_owner_reader_handles_list_and_dict_tags():
    assert policy.trace_owner_of_payload(
        {"trace": {"trace_info": {"tags": {"potens_user": "alice"}}}}
    ) == "alice"
    assert policy.trace_owner_of_payload(
        {"trace_info": {"tags": [{"key": "potens_user", "value": "bob"}]}}
    ) == "bob"
    assert policy.trace_owner_of_payload({"trace_info": {"tags": {}}}) is None


# ---------------------------------------------------------------------------
# policy: authorization matrix
# ---------------------------------------------------------------------------


def test_authorization_matrix():
    user = Identity(username="alice", role="user")
    admin = Identity(username="admin", role="admin")
    service = Identity(username="svc", role="service")

    assert policy.authorize(user, "POST", "/api/3.0/mlflow/traces/search") is None
    assert policy.authorize(user, "GET", "/api/3.0/mlflow/traces/tr-1") is None
    assert policy.authorize(user, "POST", "/api/2.0/mlflow/runs/create") is not None
    assert policy.authorize(user, "POST", "/api/2.0/mlflow/experiments/create") is not None
    # Runs are readable (and filtered to empty); the model registry is not.
    assert policy.authorize(user, "GET", "/api/2.0/mlflow/runs/search") is None
    assert policy.authorize(user, "GET", "/api/2.0/mlflow/registered-models/search") is not None
    assert policy.authorize(user, "POST", "/ajax-api/2.0/mlflow/experiments/search") is None

    assert policy.authorize(admin, "POST", "/api/2.0/mlflow/runs/create") is None
    assert policy.authorize(service, "POST", "/api/3.0/mlflow/traces") is None
    assert policy.authorize(service, "DELETE", "/api/3.0/mlflow/traces/tr-1") is not None
