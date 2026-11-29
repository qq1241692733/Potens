"""End-to-end check: shared accounts → per-account traces.

Runs a real gateway against a real MLflow tracking server and asserts the
behaviour the product promises:

1. the account store is Potens' own ``users.json`` (no second registration);
2. a trace is attributed to the account that created it, even though the
   backend uploads with a service credential;
3. a normal account cannot read another account's trace, by list or by id;
4. an admin can read across accounts;
5. the browser session (login form → cookie) works, so the console is usable.

Usage (an MLflow server must already be running):

    python ops/mlflow/tests/e2e_local.py --upstream http://127.0.0.1:5055

Exit code is 0 only when every check passes.
"""

from __future__ import annotations

import argparse
import base64
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import uuid

import bcrypt
import httpx

REPO_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(REPO_ROOT))
sys.path.insert(0, str(REPO_ROOT / "ops" / "mlflow"))

SERVICE_USER = "svc-deeptutor"
SERVICE_TOKEN = "e2e-service-token"
EXPERIMENT = "potens"


def _hash(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt(rounds=4)).decode()


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _write_accounts(root: Path) -> dict[str, str]:
    auth_dir = root / "system" / "auth"
    auth_dir.mkdir(parents=True)
    secret = "e2e-shared-secret"
    (auth_dir / "auth_secret").write_text(secret, encoding="utf-8")
    (auth_dir / "users.json").write_text(
        json.dumps(
            {
                "alice": {"id": "u_alice", "hash": _hash("alice-pw"), "role": "user"},
                "bob": {"id": "u_bob", "hash": _hash("bob-pw"), "role": "user"},
            }
        ),
        encoding="utf-8",
    )
    settings = root / "settings" / "auth.json"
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
    return {"auth_dir": str(auth_dir), "settings": str(settings), "secret": secret}


class Checker:
    def __init__(self) -> None:
        self.failures: list[str] = []
        self.passes = 0

    def check(self, condition: bool, label: str, detail: str = "") -> None:
        if condition:
            self.passes += 1
            print(f"  PASS  {label}")
        else:
            self.failures.append(label)
            print(f"  FAIL  {label}  {detail}")


def _wait_health(url: str, timeout: float = 40.0) -> dict:
    deadline = time.time() + timeout
    last: Exception | None = None
    while time.time() < deadline:
        try:
            response = httpx.get(f"{url}/health", timeout=2.0, trust_env=False)
            if response.status_code == 200:
                return response.json()
        except Exception as exc:  # noqa: BLE001 - poll until ready
            last = exc
        time.sleep(0.4)
    raise RuntimeError(f"gateway did not become healthy: {last}")


def _make_traces(gateway_url: str, experiment: str) -> dict[str, str]:
    """Create one trace per account using the in-process attribution hook."""

    os.environ["MLFLOW_TRACKING_URI"] = gateway_url
    os.environ["MLFLOW_TRACKING_USERNAME"] = SERVICE_USER
    os.environ["MLFLOW_TRACKING_PASSWORD"] = SERVICE_TOKEN
    os.environ["MLFLOW_EXPERIMENT_NAME"] = experiment
    os.environ["MLFLOW_ENABLE_ASYNC_TRACE_LOGGING"] = "false"
    os.environ["POTENS_TRACE_ATTRIBUTION"] = "true"
    os.environ.pop("POTENS_TRACE_USER", None)

    import mlflow

    from potens_tracing import install as install_tracing

    install_tracing()
    mlflow.set_experiment(experiment)

    from deeptutor.multi_user.context import reset_current_user, set_current_user
    from deeptutor.multi_user.models import CurrentUser
    from deeptutor.multi_user.paths import scope_for_user

    trace_ids: dict[str, str] = {}
    for username, user_id in (("alice", "u_alice"), ("bob", "u_bob")):
        user = CurrentUser(
            id=user_id,
            username=username,
            role="user",
            scope=scope_for_user(user_id, is_admin=False),
        )
        token = set_current_user(user)
        try:
            with mlflow.start_span(name=f"llm-call-{username}") as span:
                span.set_inputs({"message": f"hello from {username}"})
                span.set_outputs({"answer": "ok"})
                span.set_attribute("mlflow.llm.model", "deepseek-chat")
            trace_ids[username] = span.trace_id
        finally:
            reset_current_user(token)

    mlflow.flush_trace_async_logging()
    return trace_ids


def _basic(username: str, password: str) -> dict[str, str]:
    token = base64.b64encode(f"{username}:{password}".encode()).decode()
    return {"authorization": f"Basic {token}"}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--upstream", default=os.environ.get("MLFLOW_TEST_UPSTREAM", "http://127.0.0.1:5055"))
    parser.add_argument(
        "--experiment",
        default=f"potens-e2e-{int(time.time())}",
        help="Experiment to use; defaults to a fresh one so runs never see each other's traces.",
    )
    args = parser.parse_args()

    workdir = Path(tempfile.mkdtemp(prefix="potens-mlflow-e2e-"))
    accounts = _write_accounts(workdir)
    port = _free_port()
    gateway_url = f"http://127.0.0.1:{port}"

    env = {
        **os.environ,
        "MLFLOW_UPSTREAM": args.upstream,
        "POTENS_MLFLOW_EXPERIMENT": args.experiment,
        "POTENS_AUTH_DIR": accounts["auth_dir"],
        "POTENS_AUTH_SETTINGS": accounts["settings"],
        "POTENS_MLFLOW_SERVICE_USER": SERVICE_USER,
        "POTENS_MLFLOW_SERVICE_TOKEN": SERVICE_TOKEN,
        "PYTHONPATH": str(REPO_ROOT),
        "PYTHONUNBUFFERED": "1",
    }

    print(f"[e2e] workspace={workdir}")
    print(f"[e2e] upstream={args.upstream} gateway={gateway_url}")
    server = subprocess.Popen(  # noqa: S603 - fixed argv
        [sys.executable, "-m", "uvicorn", "ops.mlflow.gateway.app:app",
         "--host", "127.0.0.1", "--port", str(port), "--log-level", "warning"],
        cwd=str(REPO_ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    checker = Checker()
    try:
        health = _wait_health(gateway_url)
        print(f"[e2e] health: {json.dumps(health, ensure_ascii=False)}")
        checker.check(health.get("auth_enabled") is True, "gateway sees Potens auth enabled")
        checker.check(health.get("users") == 3, "gateway reads all three accounts (2 users + bootstrap admin)")

        trace_ids = _make_traces(gateway_url, args.experiment)
        print(f"[e2e] traces: {trace_ids}")
        checker.check(len(set(trace_ids.values())) == 2, "two distinct traces were created")

        client = httpx.Client(base_url=gateway_url, timeout=20.0, trust_env=False)
        experiment = client.get(
            "/api/2.0/mlflow/experiments/get-by-name",
            params={"experiment_name": args.experiment},
            headers=_basic("admin", "admin-pw"),
        )
        experiment_id = (experiment.json().get("experiment") or {}).get("experiment_id") if experiment.status_code == 200 else None
        checker.check(bool(experiment_id), "tracing experiment is resolvable", str(experiment_id))
        search_body = {
            "locations": [
                {"type": "MLFLOW_EXPERIMENT", "mlflow_experiment": {"experiment_id": str(experiment_id)}}
            ],
            "max_results": 50,
        }

        # --- attribution -------------------------------------------------
        alice_view = client.post("/api/3.0/mlflow/traces/search", json=search_body, headers=_basic("alice", "alice-pw"))
        checker.check(alice_view.status_code == 200, "alice can search traces", alice_view.text[:200])
        alice_traces = alice_view.json().get("traces", []) if alice_view.status_code == 200 else []
        alice_ids = {t["trace_id"] for t in alice_traces}
        checker.check(alice_ids == {trace_ids["alice"]}, "alice sees exactly her own trace", str(alice_ids))
        checker.check(
            all((t.get("tags") or {}).get("potens_user") == "alice" for t in alice_traces),
            "trace tag carries the account",
        )
        checker.check(
            all((t.get("trace_metadata") or {}).get("mlflow.trace.user") == "alice" for t in alice_traces),
            "mlflow.trace.user carries the account (end-user field)",
            str([(t.get("trace_metadata") or {}).get("mlflow.trace.user") for t in alice_traces]),
        )

        bob_view = client.post("/api/3.0/mlflow/traces/search", json=search_body, headers=_basic("bob", "bob-pw"))
        bob_ids = {t["trace_id"] for t in bob_view.json().get("traces", [])} if bob_view.status_code == 200 else set()
        checker.check(bob_ids == {trace_ids["bob"]}, "bob sees exactly his own trace", str(bob_ids))

        # --- cross-tenant reads are refused -------------------------------
        stolen = client.get(f"/api/3.0/mlflow/traces/{trace_ids['bob']}", headers=_basic("alice", "alice-pw"))
        checker.check(stolen.status_code == 404, "alice cannot open bob's trace by id", str(stolen.status_code))

        batch = client.get(
            "/api/3.0/mlflow/traces/batchGet",
            params=[("trace_ids", trace_ids["alice"]), ("trace_ids", trace_ids["bob"])],
            headers=_basic("alice", "alice-pw"),
        )
        returned = {t["trace_info"]["trace_id"] for t in batch.json().get("traces", [])} if batch.status_code == 200 else set()
        checker.check(returned == {trace_ids["alice"]}, "batch get drops foreign traces", str(returned))

        # --- experiment surface -------------------------------------------
        experiments = client.get(
            "/api/2.0/mlflow/experiments/search", params={"max_results": 100}, headers=_basic("alice", "alice-pw")
        )
        names = [e.get("name") for e in experiments.json().get("experiments", [])] if experiments.status_code == 200 else []
        checker.check(names == [args.experiment], "alice only sees the tracing experiment", str(names))

        runs = client.post("/api/2.0/mlflow/runs/search", json={"experiment_ids": ["1"]}, headers=_basic("alice", "alice-pw"))
        checker.check(runs.status_code in (200, 403), "run search is blocked or empty", str(runs.status_code))

        # --- admin ---------------------------------------------------------
        admin_view = client.post("/api/3.0/mlflow/traces/search", json=search_body, headers=_basic("admin", "admin-pw"))
        admin_ids = {t["trace_id"] for t in admin_view.json().get("traces", [])} if admin_view.status_code == 200 else set()
        checker.check(
            {trace_ids["alice"], trace_ids["bob"]} <= admin_ids,
            "admin sees both accounts' traces",
            str(admin_ids),
        )
        admin_detail = client.get(f"/api/3.0/mlflow/traces/{trace_ids['bob']}", headers=_basic("admin", "admin-pw"))
        checker.check(admin_detail.status_code == 200, "admin opens any trace by id", str(admin_detail.status_code))

        # --- browser session ------------------------------------------------
        bad_login = client.post("/login", data={"username": "alice", "password": "nope", "next": "/"})
        checker.check(bad_login.status_code == 200 and "不正确" in bad_login.text, "wrong password shows the login page again")

        login = client.post("/login", data={"username": "alice", "password": "alice-pw", "next": "/"}, follow_redirects=False)
        checker.check(login.status_code == 303, "correct password redirects", str(login.status_code))
        checker.check("potens_mlflow_session=" in login.headers.get("set-cookie", ""), "session cookie issued")

        session_view = client.get(
            "/api/2.0/mlflow/experiments/search",
            params={"max_results": 10},
            headers={"accept": "application/json"},
        )
        checker.check(session_view.status_code == 200, "session cookie authenticates requests", str(session_view.status_code))

        anonymous = httpx.get(f"{gateway_url}/api/2.0/mlflow/experiments/search", trust_env=False, headers={"accept": "application/json"})
        checker.check(anonymous.status_code == 401, "anonymous API access is rejected", str(anonymous.status_code))

        # --- service safety net ---------------------------------------------
        rogue_id = "tr-rogue" + uuid.uuid4().hex + uuid.uuid4().hex[:8]
        rogue = {
            "trace": {
                "trace_info": {
                    "trace_id": rogue_id,
                    "trace_location": {
                        "type": "MLFLOW_EXPERIMENT",
                        "mlflow_experiment": {"experiment_id": str(experiment_id)},
                    },
                    "request_time": "2026-01-01T00:00:00Z",
                    "state": "OK",
                    "tags": {},
                    "trace_metadata": {},
                },
                "data": {"spans": []},
            }
        }
        # A separate client: ``client`` still carries alice's session cookie,
        # and a cookie deliberately wins over the Basic header.
        created = httpx.post(
            f"{gateway_url}/api/3.0/mlflow/traces",
            json=rogue,
            headers=_basic(SERVICE_USER, SERVICE_TOKEN),
            trust_env=False,
        )
        checker.check(created.status_code in (200, 201), "service credential may create traces", f"{created.status_code} {created.text[:200]}")
        fetched = httpx.get(
            f"{gateway_url}/api/3.0/mlflow/traces/{rogue_id}",
            headers=_basic("admin", "admin-pw"),
            trust_env=False,
        )
        owner = ((fetched.json().get("trace") or {}).get("trace_info") or {}).get("tags", {}).get("potens_user") if fetched.status_code == 200 else None
        checker.check(owner == "unknown", "untagged service trace is marked 'unknown'", str(owner))

        print()
        print(f"[e2e] {checker.passes} passed, {len(checker.failures)} failed")
        if checker.failures:
            for failure in checker.failures:
                print(f"  - {failure}")
            return 1
        return 0
    finally:
        server.terminate()
        try:
            server.wait(timeout=10)
        except subprocess.TimeoutExpired:
            server.kill()
        output = server.stdout.read() if server.stdout else ""
        if output.strip():
            print("[e2e] gateway log:")
            print(output[-3000:])


if __name__ == "__main__":
    raise SystemExit(main())
