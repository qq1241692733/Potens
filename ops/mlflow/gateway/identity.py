"""Shared-account identity for the MLflow gateway.

MLflow's own basic-auth app keeps a second user table.  That is precisely what
this deployment must avoid: one product, one set of accounts.  So the gateway
authenticates against the files Potens already owns:

* ``data/system/auth/users.json`` — the canonical account store (bcrypt hashes)
* ``data/system/auth/auth_secret`` — the HS256 secret that signs Potens' JWTs
* ``data/user/settings/auth.json`` — the ``enabled`` switch and the bootstrap
  administrator (whose hash lives in settings, not in ``users.json``)

Three credential shapes are accepted, because three kinds of caller exist:

======================  =============================================
Browser (MLflow UI)     ``potens_mlflow_session`` cookie, issued by
                        ``/login`` or the ``/sso`` hand-off from Potens
MLflow SDK / curl       ``Authorization: Basic user:password``
Potens itself           ``Authorization: Bearer <Potens JWT>``
======================  =============================================

Nothing is cached across requests except the parsed account file, keyed by its
mtime — so creating a user in Potens makes the account usable in MLflow
immediately, and disabling one takes effect on the next request.
"""

from __future__ import annotations

import base64
from dataclasses import dataclass
from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
from pathlib import Path
import sys
import threading
import time
from typing import Any

_TRUE = {"1", "true", "yes", "on"}

SESSION_COOKIE = "potens_mlflow_session"
SESSION_VERSION = "v1"

# bcrypt cost is deliberately high, so an unknown username must not be cheaper
# to reject than a known one (that difference is a user-enumeration oracle).
_DUMMY_HASH = "$2b$12$BKy3ypX37VZpA7iVtSx9Q.7tWLodKSJsfBvNWbE8A9ep178p6V1HW"


def _env_flag(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in _TRUE


def _b64e(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64d(text: str) -> bytes:
    padding = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + padding)


@dataclass(frozen=True, slots=True)
class Identity:
    """An authenticated caller."""

    username: str
    user_id: str = ""
    role: str = "user"
    via: str = "session"

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    @property
    def is_service(self) -> bool:
        return self.role == "service"

    def header_values(self) -> dict[str, str]:
        return {
            "x-potens-user": self.username,
            "x-potens-user-id": self.user_id,
            "x-potens-role": self.role,
            "x-potens-auth-via": self.via,
        }


class IdentityStore:
    """Read-only view of Potens' account files."""

    def __init__(
        self,
        *,
        auth_dir: str | os.PathLike[str] | None = None,
        settings_file: str | os.PathLike[str] | None = None,
        service_user: str | None = None,
        service_token: str | None = None,
        session_hours: int | None = None,
    ) -> None:
        self.auth_dir = Path(auth_dir or os.environ.get("POTENS_AUTH_DIR", "/app/data/system/auth"))
        self.settings_file = Path(
            settings_file
            or os.environ.get("POTENS_AUTH_SETTINGS", "/app/data/user/settings/auth.json")
        )
        self.users_file = self.auth_dir / "users.json"
        self.secret_file = self.auth_dir / "auth_secret"
        self.service_user = (service_user or os.environ.get("POTENS_MLFLOW_SERVICE_USER", "svc-deeptutor")).strip()
        self.service_token = service_token if service_token is not None else os.environ.get(
            "POTENS_MLFLOW_SERVICE_TOKEN", ""
        )
        self.session_seconds = int(
            session_hours
            if session_hours is not None
            else os.environ.get("POTENS_MLFLOW_SESSION_HOURS", "24")
        ) * 3600
        self.cookie_secure = _env_flag("POTENS_MLFLOW_COOKIE_SECURE", False)
        self._lock = threading.Lock()
        self._cache_signature: tuple[Any, ...] | None = None
        self._users: dict[str, dict[str, Any]] = {}
        self._secret: str = ""
        self._enabled: bool = False
        self._bcrypt_warned = False

    # -- file loading ---------------------------------------------------

    def _signature(self) -> tuple[Any, ...]:
        def stat(path: Path) -> tuple[int, int]:
            try:
                info = path.stat()
                return (info.st_mtime_ns, info.st_size)
            except OSError:
                return (0, 0)

        return (stat(self.users_file), stat(self.settings_file), stat(self.secret_file))

    def _load(self) -> None:
        signature = self._signature()
        if signature == self._cache_signature:
            return
        with self._lock:
            if signature == self._cache_signature:
                return

            users: dict[str, dict[str, Any]] = {}
            try:
                raw = json.loads(self.users_file.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    for username, record in raw.items():
                        if not isinstance(record, dict):
                            continue
                        users[str(username)] = record
            except FileNotFoundError:
                pass
            except Exception as exc:
                print(f"[mlflow-gateway] users.json unreadable ({exc})", file=sys.stderr)

            enabled = False
            bootstrap: dict[str, Any] | None = None
            bootstrap_username = ""
            try:
                settings = json.loads(self.settings_file.read_text(encoding="utf-8"))
                if isinstance(settings, dict):
                    enabled = bool(settings.get("enabled"))
                    bootstrap_username = str(settings.get("username") or "").strip()
                    password_hash = str(settings.get("password_hash") or "").strip()
                    if bootstrap_username and password_hash:
                        bootstrap = {
                            "id": "local-admin" if bootstrap_username == "admin" else "",
                            "hash": password_hash,
                            "role": "admin",
                            "created_at": "",
                            "disabled": False,
                        }
            except FileNotFoundError:
                pass
            except Exception as exc:
                print(f"[mlflow-gateway] auth.json unreadable ({exc})", file=sys.stderr)

            # The bootstrap administrator is merged in memory, exactly like
            # Potens does: a stored record with the same name wins.
            if bootstrap is not None and bootstrap_username not in users:
                users[bootstrap_username] = bootstrap

            secret = ""
            try:
                secret = self.secret_file.read_text(encoding="utf-8").strip()
            except FileNotFoundError:
                secret = ""
            except Exception as exc:
                print(f"[mlflow-gateway] auth_secret unreadable ({exc})", file=sys.stderr)

            self._users = users
            self._enabled = enabled
            self._secret = secret
            self._cache_signature = signature

    # -- public API -----------------------------------------------------

    def auth_enabled(self) -> bool:
        self._load()
        return self._enabled

    def secret(self) -> str:
        self._load()
        return self._secret

    def username_exists(self, username: str) -> bool:
        self._load()
        record = self._users.get(username)
        return bool(record) and not bool(record.get("disabled"))

    def all_usernames(self) -> list[str]:
        self._load()
        return sorted(name for name, record in self._users.items() if not record.get("disabled"))

    def _verify_bcrypt(self, plain: str, hashed: str) -> bool:
        try:
            import bcrypt
        except Exception as exc:  # pragma: no cover - image always ships bcrypt
            if not self._bcrypt_warned:
                self._bcrypt_warned = True
                print(f"[mlflow-gateway] bcrypt unavailable ({exc}); basic auth disabled", file=sys.stderr)
            return False
        try:
            return bcrypt.checkpw(plain.encode("utf-8"), hashed.encode("utf-8"))
        except Exception:
            return False

    def verify_credentials(self, username: str, password: str) -> Identity | None:
        self._load()
        record = self._users.get(username)
        if not record or record.get("disabled"):
            # Pay the same bcrypt cost as a real check to avoid enumeration.
            self._verify_bcrypt(password, _DUMMY_HASH)
            return None
        hashed = str(record.get("hash") or "")
        if not hashed or not self._verify_bcrypt(password, hashed):
            return None
        role = str(record.get("role") or "user")
        return Identity(
            username=username,
            user_id=str(record.get("id") or ""),
            role=role if role in {"admin", "user"} else "user",
            via="password",
        )

    def verify_service_credentials(self, username: str, password: str) -> Identity | None:
        if not self.service_token or not self.service_user:
            return None
        if username != self.service_user:
            return None
        if not hmac.compare_digest(password, self.service_token):
            return None
        return Identity(username=self.service_user, role="service", via="service")

    def verify_service_token(self, token: str) -> Identity | None:
        """Bearer token form of the service credential (SDKs send Basic)."""

        if not self.service_token:
            return None
        if not hmac.compare_digest(token, self.service_token):
            return None
        return Identity(username=self.service_user, role="service", via="service")

    # -- JWT (Potens' own access token) ---------------------------------

    def verify_jwt(self, token: str) -> Identity | None:
        self._load()
        if not self._secret or not token:
            return None
        parts = token.split(".")
        if len(parts) != 3:
            return None
        header_b64, payload_b64, signature_b64 = parts
        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        try:
            expected = hmac.new(
                self._secret.encode("utf-8"), signing_input, hashlib.sha256
            ).digest()
            if not hmac.compare_digest(expected, _b64d(signature_b64)):
                return None
            header = json.loads(_b64d(header_b64))
            if str(header.get("alg", "")) != "HS256":
                return None
            payload = json.loads(_b64d(payload_b64))
        except Exception:
            return None

        now = time.time()
        expiry = payload.get("exp")
        if expiry is not None:
            try:
                if float(expiry) < now:
                    return None
            except (TypeError, ValueError):
                return None
        not_before = payload.get("nbf")
        if not_before is not None:
            try:
                if float(not_before) > now + 5:
                    return None
            except (TypeError, ValueError):
                return None

        username = str(payload.get("sub") or "").strip()
        if not username:
            return None
        role = str(payload.get("role") or "user")
        user_id = str(payload.get("uid") or "")
        record = self._users.get(username) or {}
        if record.get("disabled"):
            return None
        return Identity(
            username=username,
            user_id=user_id or str(record.get("id") or ""),
            role=role if role in {"admin", "user"} else "user",
            via="jwt",
        )

    # -- session cookie -------------------------------------------------

    def _sign(self, value: str) -> str:
        return _b64e(
            hmac.new(self._secret.encode("utf-8"), value.encode("ascii"), hashlib.sha256).digest()
        )

    def issue_session(self, identity: Identity, *, ttl_seconds: int | None = None) -> str:
        self._load()
        if not self._secret:
            # An empty HMAC key would let anyone forge a cookie, so refuse
            # rather than hand out a worthless "session".
            raise RuntimeError("auth_secret is missing; enable Potens auth first")
        ttl = int(ttl_seconds if ttl_seconds is not None else self.session_seconds)
        payload = {
            "u": identity.username,
            "i": identity.user_id,
            "r": identity.role,
            "exp": int(datetime.now(timezone.utc).timestamp()) + ttl,
        }
        body = _b64e(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
        return f"{SESSION_VERSION}.{body}.{self._sign(body)}"

    def read_session(self, token: str) -> Identity | None:
        self._load()
        if not self._secret or not token:
            return None
        parts = token.split(".")
        if len(parts) != 3 or parts[0] != SESSION_VERSION:
            return None
        body = parts[1]
        if not hmac.compare_digest(self._sign(body), parts[2]):
            return None
        try:
            payload = json.loads(_b64d(body))
        except Exception:
            return None
        try:
            if int(payload.get("exp") or 0) < int(time.time()):
                return None
        except (TypeError, ValueError):
            return None
        username = str(payload.get("u") or "").strip()
        if not username:
            return None
        record = self._users.get(username) or {}
        if record.get("disabled"):
            return None
        role = str(payload.get("r") or "user")
        return Identity(
            username=username,
            user_id=str(payload.get("i") or record.get("id") or ""),
            role=role if role in {"admin", "user"} else "user",
            via="session",
        )


def describe_settings(store: IdentityStore) -> dict[str, Any]:
    """Diagnostics surfaced by ``/health`` — never includes hashes or secrets."""

    store._load()  # noqa: SLF001 - diagnostics need the current snapshot
    return {
        "auth_enabled": store.auth_enabled(),
        "users": len(store.all_usernames()),
        "secret_present": bool(store.secret()),
        "service_user": store.service_user,
        "service_configured": bool(store.service_token),
        "cookie_secure": store.cookie_secure,
        "session_hours": round(store.session_seconds / 3600, 2),
    }
