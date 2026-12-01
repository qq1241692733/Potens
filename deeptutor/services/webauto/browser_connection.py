"""BrowserSkill connection service — daemon lifecycle, pairing, devices.

Wraps the stock ``bsk`` daemon commands (verified against bsk 0.4.2):

* ``bsk status --json`` — daemon probe (version, protocol, browsers, sessions)
* ``bsk daemon pair --json`` — one-use pairing link (plain-text stdout,
  ``<public_url>#<token>``, 5-minute TTL; **requires server mode**)
* ``bsk daemon devices --json`` — paired remote browsers
* ``bsk daemon revoke [--all | DEVICE_ID] --json``
* ``bsk daemon start [--mode server ...]`` / ``stop`` — lifecycle

Two connection modes, mirroring the WeKnora toolbox surface:

* **local** — the daemon runs on the Potens host in local mode; the
  user's browser extension connects to it directly (no pairing). This is
  the desktop/personal-mode deployment.
* **remote** — the daemon runs on the Potens server in *server* mode
  (``--mode server``) and browsers connect outbound over (W)WS using a
  one-use pairing link. Non-loopback listen requires TLS; the common
  deployment is loopback listen behind a TLS-terminating reverse proxy
  that forwards the extension WebSocket path.
"""

from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from typing import Any

from deeptutor.services.path_service import get_path_service
from deeptutor.services.settings.interface_settings import atomic_update

logger = logging.getLogger(__name__)

MODE_LOCAL = "local"
MODE_REMOTE = "remote"
CONNECTION_MODES: tuple[str, ...] = (MODE_LOCAL, MODE_REMOTE)

_DEFAULT_SETTINGS: dict[str, Any] = {
    "mode": MODE_LOCAL,
    # Remote mode: the public (W)WS URL browsers use, path included — it is
    # embedded verbatim into pairing links. E.g. wss://deeptutor.example.com/bsk/extension
    "public_url": "",
    "listen": "127.0.0.1",
    "tls_cert": "",
    "tls_key": "",
}

_PAIR_EXPIRES_S = 300  # bsk's default one-use pairing TTL (5m)
_SPAWN_GRACE_S = 1.5  # how long a fresh server-mode daemon must survive
_PROBE_TIMEOUT_S = 8.0
_ACTION_TIMEOUT_S = 20.0

# Windows: the host process very often runs inside a Job Object that is not
# breakaway-enabled (desktop app sandboxes, service wrappers, our own
# wrappers). bsk's detached auto-start then fails with
#   "cannot start an independent Windows daemon; the Job Object of this
#    process does not allow breakaway ... (os error 5): 拒绝访问"
# A detached child cannot leave the job either, but a *foreground* child can
# simply live inside it — so we run the daemon ourselves in that case.
_BREAKAWAY_MARKERS = (
    "does not allow breakaway",
    "cannot start an independent windows daemon",
    "job object",
    "os error 5",
    "拒绝访问",
)
_MANAGED_DAEMON: subprocess.Popen | None = None


def _is_breakaway_error(text: str) -> bool:
    low = (text or "").lower()
    return any(marker in low for marker in _BREAKAWAY_MARKERS)


def _managed_daemon_running() -> bool:
    return _MANAGED_DAEMON is not None and _MANAGED_DAEMON.poll() is None


class BrowserConnectionError(RuntimeError):
    """A daemon action failed; ``hint`` carries bsk's own guidance."""

    def __init__(self, message: str, *, hint: str = "", code: str = "") -> None:
        super().__init__(message)
        self.hint = hint
        self.code = code


# Where the CLI usually lands when it was not put on PATH by hand: our own
# images install it to /usr/local/bin, the official installer drops it in
# ~/.local/bin. Checked only as a fallback — PATH still wins.
_BSK_FALLBACK_PATHS = (
    "/usr/local/bin/bsk",
    "/usr/bin/bsk",
    "~/.local/bin/bsk",
    "~/.local/bin/bsk.exe",
)


def _bsk_path() -> str | None:
    """Locate the BrowserSkill CLI.

    ``BSK_BIN`` overrides everything (useful for tests and for hosts that keep
    the binary outside PATH). Otherwise PATH is authoritative, with the two
    well-known install locations as a fallback — supervisord children inherit
    the daemon's environment, which is not always the PATH a shell would use.
    """
    import os

    override = (os.environ.get("BSK_BIN") or "").strip()
    if override:
        return override
    found = shutil.which("bsk")
    if found:
        return found
    for candidate in _BSK_FALLBACK_PATHS:
        path = Path(candidate).expanduser()
        if path.is_file() and os.access(path, os.X_OK):
            return str(path)
    if sys.platform == "win32":
        return shutil.which("bsk.exe")
    return None


def _settings_file() -> Path:
    return get_path_service().get_user_root() / "settings" / "browser_connection.json"


def get_browser_settings() -> dict[str, Any]:
    path = _settings_file()
    if path.exists():
        try:
            with open(path, encoding="utf-8") as f:
                saved = json.load(f)
            if isinstance(saved, dict):
                merged = dict(_DEFAULT_SETTINGS)
                merged.update({k: v for k, v in saved.items() if k in _DEFAULT_SETTINGS})
                if merged["mode"] not in CONNECTION_MODES:
                    merged["mode"] = MODE_LOCAL
                return merged
        except Exception:
            pass
    return dict(_DEFAULT_SETTINGS)


def update_browser_settings(patch: dict[str, Any]) -> dict[str, Any]:
    allowed = {k: v for k, v in patch.items() if k in _DEFAULT_SETTINGS}
    if "mode" in allowed and allowed["mode"] not in CONNECTION_MODES:
        raise BrowserConnectionError(f"invalid mode: {allowed['mode']}")
    for key in ("public_url", "listen", "tls_cert", "tls_key"):
        if isinstance(allowed.get(key), str):
            allowed[key] = allowed[key].strip()
    merged = {**get_browser_settings(), **allowed}
    if merged["mode"] == MODE_REMOTE and not merged.get("public_url"):
        # bsk refuses ``--mode server`` without it, which would leave no
        # daemon at all (pairing then fails with a confusing auto-start hint).
        raise BrowserConnectionError(
            "remote mode requires the public WebSocket URL (e.g. wss://host/bsk/extension, "
            "or ws://127.0.0.1:<port>/extension behind an SSH tunnel)"
        )
    saved = atomic_update(
        _settings_file(),
        lambda stored: {**stored, **allowed},
    )
    return get_browser_settings() if isinstance(saved, dict) else dict(_DEFAULT_SETTINGS)


def _effective_home() -> str:
    """Home directory of the account this process actually runs as.

    ``$HOME`` cannot be trusted here: the container entrypoint starts as root
    and supervisord drops to ``deeptutor`` without rewriting it, so ``$HOME``
    still points at ``/root`` — a directory the app user cannot open.
    """
    import os

    if os.name == "nt":
        return os.environ.get("USERPROFILE") or os.path.expanduser("~")
    try:
        import pwd

        return pwd.getpwuid(os.geteuid()).pw_dir
    except Exception:
        return os.environ.get("HOME") or os.path.expanduser("~")


def _bsk_env() -> dict[str, str]:
    """Environment for bsk invocations.

    Once we own the daemon (foreground child, see ``_start_managed_daemon``)
    client commands must not try their own auto-start: every attempt would
    hit the same Windows Job Object breakaway failure and bury the real
    result under that error.
    """
    import os

    env = dict(os.environ)
    # bsk keeps its discovery file, lock and IPC socket under ``$HOME/.bsk``.
    # In the shipped image the backend is launched by a root-owned entrypoint
    # that drops privileges, so ``HOME`` can still be ``/root`` even though the
    # process runs as ``deeptutor``: bsk then looks in a directory this user
    # cannot read and *every* client command fails with "read
    # /root/.bsk/daemon.json: Permission denied". Pin HOME to the effective
    # user's real home so the daemon and its clients agree on one directory.
    home = _effective_home()
    if home:
        env["HOME"] = home
    if _managed_daemon_running():
        env["BSK_AUTO_START"] = "0"
    env.setdefault("NO_COLOR", "1")
    return env


async def _run_bsk(
    argv: list[str],
    *,
    timeout: float = _ACTION_TIMEOUT_S,
) -> tuple[int, str, str]:
    """Run one bsk command; return (exit code, stdout, stderr)."""
    bsk = _bsk_path()
    if bsk is None:
        raise BrowserConnectionError(
            "BrowserSkill CLI (bsk) not found on PATH",
            hint="install the bsk CLI and re-open this page",
            code="bsk_missing",
        )
    # Capture into temp files, not pipes: ``bsk daemon start`` forks a
    # background daemon that inherits the output handles, so reading a pipe to
    # EOF would block until that daemon exits (→ spurious timeout).
    with tempfile.TemporaryFile() as out_f, tempfile.TemporaryFile() as err_f:
        try:
            proc = await asyncio.create_subprocess_exec(
                bsk, *argv,
                stdin=asyncio.subprocess.DEVNULL,
                stdout=out_f,
                stderr=err_f,
                env=_bsk_env(),
            )
        except FileNotFoundError as exc:
            raise BrowserConnectionError(f"bsk not executable: {exc}", code="bsk_missing") from exc
        try:
            await asyncio.wait_for(proc.wait(), timeout=timeout)
        except asyncio.TimeoutError:
            try:
                proc.kill()
            except ProcessLookupError:
                pass
            await proc.wait()
            raise BrowserConnectionError(f"bsk {' '.join(argv)} timed out") from None
        out_f.seek(0)
        err_f.seek(0)
        stdout, stderr = out_f.read(), err_f.read()
    return (
        proc.returncode or 0,
        stdout.decode("utf-8", errors="replace").strip(),
        stderr.decode("utf-8", errors="replace").strip(),
    )


def _parse_bsk_json(text: str) -> Any:
    """bsk emits JSON on stdout; on error the payload may ride stderr instead."""
    if not text:
        return None
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return None


def _raise_for_error(payload: Any, fallback: str) -> None:
    """Map bsk's structured error envelope ({code, message, hint}) to our error."""
    if isinstance(payload, dict) and (payload.get("exit_code") not in (None, 0)):
        raise BrowserConnectionError(
            str(payload.get("message") or fallback),
            hint=str(payload.get("hint") or ""),
            code=str(payload.get("code") or ""),
        )


async def probe_daemon() -> dict[str, Any]:
    """``bsk status --json`` → normalized daemon probe (never raises)."""
    try:
        code, out, err = await _run_bsk(["status", "--json"], timeout=_PROBE_TIMEOUT_S)
    except BrowserConnectionError as exc:
        return {"running": False, "error": str(exc)}
    payload = _parse_bsk_json(out) or _parse_bsk_json(err)
    if code != 0 or not isinstance(payload, dict):
        return {"running": False, "error": out or err or f"exit {code}"}
    browsers = payload.get("browsers")
    return {
        "running": True,
        "version": str(payload.get("daemon_version") or ""),
        "protocol": str(payload.get("protocol_version") or ""),
        "pid": payload.get("pid"),
        "uptime_secs": payload.get("uptime_secs"),
        "browsers_connected": len(browsers) if isinstance(browsers, list) else 0,
        "browsers": browsers if isinstance(browsers, list) else [],
    }


async def list_devices() -> list[dict[str, Any]]:
    """Paired remote browsers (``bsk daemon devices --json``).

    bsk ≥0.5 keeps revoked/expired grants in the listing as history — only
    ``status == "active"`` entries are real devices, the rest are filtered.
    """
    try:
        code, out, err = await _run_bsk(["daemon", "devices", "--json"], timeout=_PROBE_TIMEOUT_S)
    except BrowserConnectionError:
        return []
    payload = _parse_bsk_json(out)
    if isinstance(payload, list):
        return [
            d for d in payload if isinstance(d, dict) and str(d.get("status") or "") == "active"
        ]
    return []


async def get_connection_status() -> dict[str, Any]:
    """Full status for the browser-connection panel."""
    settings = get_browser_settings()
    installed = _bsk_path() is not None
    daemon = await probe_daemon() if installed else {"running": False}
    devices = await list_devices() if installed and daemon.get("running") else []
    connected = bool(daemon.get("running")) and int(daemon.get("browsers_connected") or 0) > 0
    # The panel's three-state pill mirrors WeKnora: connected / offline
    # (paired but not connected) / not paired.
    state = "connected" if connected else ("offline" if devices else "not_paired")
    return {
        "enabled": installed,
        "state": state,
        "daemon": daemon,
        "devices": devices,
        "settings": settings,
        # Where the server itself runs. The panel uses this to seed the
        # listener address: inside a container the daemon must bind
        # 0.0.0.0 (and therefore TLS) to be reachable by the host reverse
        # proxy, while a desktop install keeps the loopback default.
        "runtime": {"container": Path("/.dockerenv").exists()},
        "min_extension_version": "0.5.0",
        # We ship our own Potens Bridge build instead of linking the public
        # extension stores: this daemon (and backends/bsk.py) speaks protocol
        # 1.9, and a build taken from a different upstream branch can carry
        # another protocol major, which the daemon rejects at handshake. The
        # file lives in web/public/extensions/ and is copied into the image.
        "extension_package": {
            "url": "/extensions/potens-bridge-chrome.zip",
            "filename": "potens-bridge-chrome.zip",
            "version": "0.5.0",
            "cli_version": "0.5.0",
            "protocol": "1.9",
        },
    }


async def create_pairing_link(origin: str = "") -> dict[str, Any]:
    """Generate a one-use pairing link (server mode must be running).

    The link's prefix is whatever ``--public-url`` the *running* daemon was
    started with, so the link doubles as a mode probe. A link that does not
    start with the configured public URL means the daemon is still in local
    mode — usually because the remote settings were never applied, or the
    apply failed. Handing that link to the extension silently flips it back
    to "this machine" and then fails with "配对未完成", so it is refused here
    with a message the panel can show verbatim.
    """
    settings = get_browser_settings()
    remote = settings.get("mode") == MODE_REMOTE
    public_url = str(settings.get("public_url") or "").strip().rstrip("/")

    if remote and not public_url:
        raise BrowserConnectionError(
            "remote mode requires the public WebSocket URL",
            hint=(
                "fill in the (W)WS address your reverse proxy exposes, e.g. "
                "wss://your-domain/bsk/extension, then apply"
            ),
            code="public_url_missing",
        )

    argv = ["daemon", "pair", "--json"]
    code, out, err = await _run_bsk(argv, timeout=_ACTION_TIMEOUT_S)
    payload = _parse_bsk_json(out) or _parse_bsk_json(err)
    _raise_for_error(payload, f"bsk daemon pair exited {code}")
    if code != 0:
        raise BrowserConnectionError(out or err or f"exit {code}")
    # bsk prints the bare link (``<public_url>#<token>``) even under --json.
    link = ""
    if isinstance(payload, dict):
        link = str(payload.get("pairing_link") or payload.get("link") or "")
    if not link:
        link = out.splitlines()[0].strip() if out else ""
    if not link or "#" not in link:
        raise BrowserConnectionError(f"unexpected pairing output: {out[:200]}")

    if remote:
        prefix = link.split("#", 1)[0].rstrip("/")
        if prefix != public_url:
            raise BrowserConnectionError(
                f"daemon is still in local mode — its pairing link points at {prefix}",
                hint=(
                    "apply the remote settings first (the daemon restarts in server mode), "
                    "then copy a fresh pairing link"
                ),
                code="mode_not_applied",
            )
    return {
        "pairing_link": link,
        "expires_in": _PAIR_EXPIRES_S,
        "mode": settings.get("mode") or MODE_LOCAL,
    }


async def revoke_devices(device_id: str = "", *, revoke_all: bool = False) -> dict[str, Any]:
    """Revoke one device grant, or every grant + outstanding pairing links."""
    if revoke_all or not device_id:
        argv = ["daemon", "revoke", "--all", "--json"]
    else:
        argv = ["daemon", "revoke", device_id, "--json"]
    code, out, err = await _run_bsk(argv, timeout=_ACTION_TIMEOUT_S)
    payload = _parse_bsk_json(out) or _parse_bsk_json(err)
    _raise_for_error(payload, f"bsk daemon revoke exited {code}")
    if code != 0:
        raise BrowserConnectionError(out or err or f"exit {code}")
    return {"revoked": True}


async def restart_daemon() -> dict[str, Any]:
    """Apply the stored settings: restart the daemon in the configured mode.

    Local mode → plain restart (bsk's default managed daemon), with a
    foreground-child fallback on Windows when the host forbids breakaway.
    Remote mode → stop, then spawn a detached ``--mode server`` process with
    the configured listen/TLS/public-url flags. Returns the post-restart probe.
    """
    settings = get_browser_settings()
    # Stop is idempotent; bsk no-ops when nothing is running.
    await _run_bsk(["daemon", "stop"], timeout=_ACTION_TIMEOUT_S)
    if settings["mode"] == MODE_LOCAL:
        code, out, err = await _run_bsk(["daemon", "start"], timeout=_ACTION_TIMEOUT_S)
        detail = " ".join((out or err or "").split())
        if code != 0:
            if "already" in detail.lower():
                pass
            elif sys.platform == "win32" and _is_breakaway_error(detail):
                # The Job Object blocks bsk's detached spawn; keep the daemon
                # as our own foreground child instead (it stays inside the
                # job, which is exactly what makes it start).
                logger.warning(
                    "bsk daemon auto-start blocked by Windows job object; "
                    "falling back to a managed foreground daemon"
                )
                code, out, err = await _start_managed_daemon()
                if code != 0:
                    raise BrowserConnectionError(
                        "bsk daemon 无法启动(Windows 前台托管模式)",
                        hint=(
                            "本进程运行在禁止 breakaway 的 Windows Job Object 中,bsk 无法"
                            "自行拉起后台 daemon;已尝试以 `bsk daemon start --foreground` "
                            f"托管启动但仍失败: {_daemon_log_tail(400)}"
                        ),
                        code="daemon_start_failed",
                    )
            else:
                raise BrowserConnectionError(
                    "bsk daemon 启动失败",
                    hint=detail or f"daemon start exited {code}",
                    code="daemon_start_failed",
                )
    else:
        if not settings.get("public_url"):
            raise BrowserConnectionError(
                "remote mode requires the public WebSocket URL — set it and apply again"
            )
        argv = ["daemon", "start", "--mode", "server", "--listen", settings["listen"]]
        if settings.get("public_url"):
            argv += ["--public-url", settings["public_url"]]
        if settings.get("tls_cert") and settings.get("tls_key"):
            argv += ["--tls-cert", settings["tls_cert"], "--tls-key", settings["tls_key"]]
        proc = _spawn_detached_daemon(argv)
        # A config error (bad URL, TLS files, port in use) makes bsk exit at
        # once; surface its message instead of "daemon not running" later.
        await asyncio.sleep(_SPAWN_GRACE_S)
        if proc is not None and proc.poll() is not None:
            raise BrowserConnectionError(
                f"bsk server-mode daemon exited ({proc.returncode}): {_daemon_log_tail()}"
            )
    # The server-mode process needs a moment before it answers status.
    await asyncio.sleep(2)
    return await probe_daemon()


def _daemon_log_file() -> Path:
    return _settings_file().with_name("bsk-server-daemon.log")


def _managed_daemon_log_file() -> Path:
    return _settings_file().with_name("bsk-managed-daemon.log")


async def _start_managed_daemon() -> tuple[int, str, str]:
    """Start ``bsk daemon start --foreground`` as a child of this process.

    Returns ``(exit_code, stdout, stderr)`` mirroring :func:`_run_bsk`: 0 when
    the daemon answered ``bsk status`` after the grace period, non-zero (with
    the log tail as stderr) when it died or never came up.
    """
    global _MANAGED_DAEMON

    bsk = _bsk_path()
    if bsk is None:
        return 1, "", "BrowserSkill CLI (bsk) not found on PATH"

    # A previous managed child may still be alive; don't stack daemons.
    if _managed_daemon_running():
        return 0, "", ""

    log_path = _managed_daemon_log_file()
    log_path.parent.mkdir(parents=True, exist_ok=True)
    kwargs: dict[str, Any] = {
        "stdin": subprocess.DEVNULL,
        "stdout": open(log_path, "wb"),  # noqa: SIM115 - handed to the child
        "stderr": subprocess.STDOUT,
        "env": {**_bsk_env(), "BSK_AUTO_START": "0"},
    }
    if sys.platform == "win32":
        # No DETACHED_PROCESS: the daemon must stay inside our job on purpose.
        kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW  # type: ignore[attr-defined]
    else:
        kwargs["start_new_session"] = True
    log_handle = kwargs["stdout"]
    try:
        proc = subprocess.Popen([bsk, "daemon", "start", "--foreground"], **kwargs)
    except OSError as exc:
        return 1, "", f"failed to launch daemon: {exc}"
    finally:
        log_handle.close()  # type: ignore[union-attr]
    _MANAGED_DAEMON = proc

    await asyncio.sleep(_SPAWN_GRACE_S)
    if proc.poll() is not None:
        _MANAGED_DAEMON = None
        return (
            int(proc.returncode or 1),
            "",
            _daemon_log_tail_for(log_path, 600) or "daemon exited immediately",
        )
    # Give the daemon a moment to bind and answer status.
    for _ in range(10):
        probe = await probe_daemon()
        if probe.get("running"):
            return 0, "", ""
        await asyncio.sleep(0.5)
    return 1, "", _daemon_log_tail_for(log_path, 600) or "daemon did not answer bsk status"


def _daemon_log_tail_for(path: Path, limit: int = 600) -> str:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    import re

    text = re.sub(r"\x1b\[[0-9;]*m", "", text).strip()
    return text[-limit:]


def _daemon_log_tail(limit: int = 600) -> str:
    return _daemon_log_tail_for(_daemon_log_file(), limit) or "(no output)"


def _spawn_detached_daemon(argv: list[str]) -> subprocess.Popen | None:
    """Spawn ``bsk daemon start --mode server`` detached from the app process
    (it stays in the foreground by design, so it must not block us)."""
    bsk = _bsk_path()
    if bsk is None:
        raise BrowserConnectionError("BrowserSkill CLI (bsk) not found on PATH", code="bsk_missing")
    log_path = _daemon_log_file()
    log_path.parent.mkdir(parents=True, exist_ok=True)
    log_f = open(log_path, "wb")  # noqa: SIM115 - handed to the child process
    kwargs: dict[str, Any] = {
        "stdout": log_f,
        "stderr": subprocess.STDOUT,
        "stdin": subprocess.DEVNULL,
    }
    if sys.platform == "win32":
        kwargs["creationflags"] = (
            subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP  # type: ignore[attr-defined]
        )
    else:
        kwargs["start_new_session"] = True
    try:
        proc = subprocess.Popen([bsk, *argv], **kwargs)
    except OSError as exc:
        raise BrowserConnectionError(f"failed to launch daemon: {exc}") from exc
    finally:
        log_f.close()
    _SPAWNED.append(proc)
    # Reap earlier children that have exited so they don't linger as zombies.
    _SPAWNED[:] = [p for p in _SPAWNED if p.poll() is None]
    return proc


_SPAWNED: list[subprocess.Popen] = []


__all__ = [
    "BrowserConnectionError",
    "CONNECTION_MODES",
    "MODE_LOCAL",
    "MODE_REMOTE",
    "create_pairing_link",
    "get_browser_settings",
    "get_connection_status",
    "list_devices",
    "probe_daemon",
    "restart_daemon",
    "revoke_devices",
    "update_browser_settings",
]
