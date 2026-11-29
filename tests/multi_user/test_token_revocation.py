"""Regression tests for JWT revocation via per-account token_version."""

from deeptutor.multi_user import identity
from deeptutor.services import auth as auth_service


def _isolated_auth(tmp_path, monkeypatch):
    """Point both stores at a scratch directory and use a throwaway secret."""
    users_file = tmp_path / "users.json"
    monkeypatch.setattr(identity, "USERS_FILE", users_file)
    monkeypatch.setattr(identity, "LEGACY_USERS_FILE", tmp_path / "legacy.json")
    monkeypatch.setattr(auth_service, "AUTH_SECRET", "test-only-secret")
    monkeypatch.setattr(auth_service, "AUTH_ENABLED", True)
    monkeypatch.setattr(auth_service, "POCKETBASE_ENABLED", False)
    return users_file


def test_role_change_revokes_previously_issued_token(tmp_path, monkeypatch):
    _isolated_auth(tmp_path, monkeypatch)
    identity.save_user("alice", "hash-before", role="user")

    old_token = auth_service.create_token("alice", "user")
    assert auth_service.decode_token(old_token) is not None

    assert identity.set_role("alice", "admin") is True

    # The old JWT still carries role=user and tv=0; it must stop working.
    assert auth_service.decode_token(old_token) is None

    new_token = auth_service.create_token("alice", "admin")
    payload = auth_service.decode_token(new_token)
    assert payload is not None
    assert payload.role == "admin"
    assert payload.token_version == 1


def test_password_change_revokes_previously_issued_token(tmp_path, monkeypatch):
    _isolated_auth(tmp_path, monkeypatch)
    identity.save_user("bob", "hash-before", role="user")

    old_token = auth_service.create_token("bob", "user")
    assert auth_service.decode_token(old_token) is not None

    updated = identity.set_password("bob", "hash-after")
    assert updated is not None
    assert updated["token_version"] == 1
    assert auth_service.decode_token(old_token) is None

    new_token = auth_service.create_token("bob", "user")
    assert auth_service.decode_token(new_token) is not None


def test_legacy_token_without_version_still_works_until_account_changes(tmp_path, monkeypatch):
    """Tokens issued before this change have no 'tv' claim (defaults to 0)."""
    _isolated_auth(tmp_path, monkeypatch)
    identity.save_user("carol", "hash", role="user")

    token = auth_service.create_token("carol", "user")
    # Simulate a pre-upgrade token by removing the version claim.
    from jose import jwt

    payload = jwt.decode(token, auth_service.AUTH_SECRET, algorithms=["HS256"])
    payload.pop("tv", None)
    legacy_token = jwt.encode(payload, auth_service.AUTH_SECRET, algorithm="HS256")

    assert auth_service.decode_token(legacy_token) is not None


def test_disabled_account_cannot_log_in_or_use_existing_token(tmp_path, monkeypatch):
    _isolated_auth(tmp_path, monkeypatch)
    hashed = auth_service.hash_password("s3cret")
    identity.save_user("dave", hashed, role="user")

    token = auth_service.create_token("dave", "user")
    assert auth_service.authenticate("dave", "s3cret") is not None

    users = identity.load_users()
    users["dave"]["disabled"] = True
    identity._write_users(users)

    assert auth_service.authenticate("dave", "s3cret") is None
    assert auth_service.decode_token(token) is None
