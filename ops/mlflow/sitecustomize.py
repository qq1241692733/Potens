"""Potens production observability bootstrap (MLflow Tracing).

This file is bind-mounted into the container at ``/app/sitecustomize.py`` by
``docker-compose.mlflow.yml``. ``/app`` is already on the backend's PYTHONPATH
(set in the Dockerfile's supervisord config), so Python imports this module
automatically at interpreter startup in every backend process — the uvicorn
server, the turn engine, and isolated worker subprocesses alike — without any
change to Potens source code.

Design rules:

* Opt-in: does nothing unless ``DEEPTUTOR_MLFLOW_ENABLED`` is truthy.
* Never fatal: every failure is reported to stderr and the app starts untraced.
  Observability must never take the deployment down.
* Idempotent: safe to import in any number of processes; autolog patches are
  process-local and applied once at interpreter start.

Removal: delete the volume mount (or set ``DEEPTUTOR_MLFLOW_ENABLED=false``)
and restart — no code cleanup required.
"""

from __future__ import annotations

import atexit
import importlib
import os
import sys

_TRUE_VALUES = {"1", "true", "yes", "on"}

# SDK flavors Potens' providers actually use (see
# deeptutor/services/llm/provider_core/). Each autolog call patches the SDK in
# this process so every chat-completion call emits an MLflow trace span with
# model, messages, token usage, latency, and errors.
_AUTOLOG_MODULES = ("mlflow.openai", "mlflow.anthropic")


def _enabled() -> bool:
    return os.environ.get("DEEPTUTOR_MLFLOW_ENABLED", "").strip().lower() in _TRUE_VALUES


def _should_skip() -> bool:
    """Don't instrument short-lived tooling processes.

    ``sitecustomize`` runs for *every* interpreter in the container, including
    the ``pip install`` that ``DEEPTUTOR_EXTRAS`` triggers at start-up.  Tracing
    a package install is pointless and would slow it down, so skip the obvious
    cases.
    """

    argv = [os.path.basename(str(arg)) for arg in sys.argv[:3]]
    return any("pip" in arg for arg in argv)


def _bootstrap() -> None:
    if not _enabled() or _should_skip():
        return

    # These must be set before `import mlflow` to take effect.
    # Don't phone usage statistics home from production containers, and
    # silence the agent-hint INFO line the full mlflow package prints.
    os.environ.setdefault("MLFLOW_DISABLE_TELEMETRY", "true")
    os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")

    try:
        import mlflow
    except Exception as exc:
        print(
            f"[observability] DEEPTUTOR_MLFLOW_ENABLED is set but mlflow is not "
            f"importable ({exc}); tracing disabled. Install it with "
            f"DEEPTUTOR_EXTRAS=observability.",
            file=sys.stderr,
        )
        return

    try:
        # Upload traces on a background thread so LLM calls never block on the
        # tracking server; buffered traces are flushed on graceful shutdown.
        # MLflow reads TWO different switches: MLFLOW_ENABLE_ASYNC_LOGGING is
        # for runs, MLFLOW_ENABLE_ASYNC_TRACE_LOGGING is the trace one (default
        # on). Setting the run switch here was a no-op that made the comment a
        # lie; set the trace switch so the intent is real and visible.
        os.environ.setdefault("MLFLOW_ENABLE_ASYNC_TRACE_LOGGING", "true")

        # Per-account attribution (see potens_tracing.py). Installed before
        # autolog so the patched processor is in place for the first trace.
        try:
            from potens_tracing import install as install_potens_tracing

            install_potens_tracing()
        except Exception as exc:
            print(f"[observability] per-account tracing unavailable ({exc})", file=sys.stderr)

        experiment = os.environ.get("MLFLOW_EXPERIMENT_NAME", "deeptutor")
        try:
            mlflow.set_experiment(experiment)
        except Exception as exc:
            # A missing/unreachable experiment must not disable tracing:
            # spans fall back to the server's default experiment.
            print(
                f"[observability] set_experiment({experiment!r}) failed ({exc}); "
                f"falling back to the default experiment.",
                file=sys.stderr,
            )

        # `mlflow-tracing` (the slim tracing wheel) ships no tracking client, so
        # mlflow/tracking/fluent.py::_get_experiment_id_from_env() raises
        # NameError("MlflowClient") on *every* span start as soon as
        # MLFLOW_EXPERIMENT_NAME is in the environment -- the span is then
        # dropped and the call goes untraced. The active experiment is already
        # pinned by set_experiment() above, so remove the variable and let span
        # creation use the process-wide active experiment instead.
        os.environ.pop("MLFLOW_EXPERIMENT_NAME", None)

        for module_name in _AUTOLOG_MODULES:
            try:
                importlib.import_module(module_name).autolog(log_traces=True)
            except Exception as exc:
                print(f"[observability] {module_name}.autolog failed ({exc})", file=sys.stderr)

        atexit.register(mlflow.flush_trace_async_logging)
        print(
            f"[observability] MLflow tracing -> {mlflow.get_tracking_uri()} "
            f"experiment={experiment}",
            file=sys.stderr,
        )
    except Exception as exc:
        print(f"[observability] bootstrap failed ({exc}); tracing disabled.", file=sys.stderr)


_bootstrap()
