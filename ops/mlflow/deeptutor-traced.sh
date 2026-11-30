#!/usr/bin/env bash
# One-command local stack for MLflow observability with Potens accounts.
#
#   bash ops/mlflow/deeptutor-traced.sh start          # prod frontend by default
#   bash ops/mlflow/deeptutor-traced.sh stop           # stop everything
#   bash ops/mlflow/deeptutor-traced.sh status         # show port health
#   bash ops/mlflow/deeptutor-traced.sh restart        # stop + start
#   FRONTEND_MODE=dev ./deeptutor-traced.sh start      # dev server (hot reload)
#
# Frontend runs in PRODUCTION mode by default: builds once if needed, then
# serves the optimized bundle (fast, no on-demand compile hangs).
# Set FRONTEND_MODE=dev to use the hot-reload dev server instead.
#
# Logs stream into the console after start; Ctrl+C detaches only.
#
# Chain: MLflow :5000 -> identity gateway :5001 -> backend :8001 -> frontend :4001
# Config/credentials come from ops/mlflow/local.env (gitignored).
set -euo pipefail

OPS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && { pwd -W 2>/dev/null || pwd; })"
REPO_ROOT="$(cd "$OPS_DIR/../.." && { pwd -W 2>/dev/null || pwd; })"
cd "$REPO_ROOT"

ENV_FILE="$OPS_DIR/local.env"
if [[ -f "$ENV_FILE" ]]; then
  set -a; source "$ENV_FILE"; set +a
fi

PY="$REPO_ROOT/.venv/Scripts/python.exe"
[[ -x "$PY" ]] || PY="$(command -v python || true)"
[[ -n "$PY" ]] || { echo "python not found" >&2; exit 1; }

UVX="${UVX:-$(command -v uvx || true)}"
NODE="${POTENS_NODE:-D:/Program Files/nodejs/node.exe}"
[[ -x "$NODE" ]] || NODE="$(command -v node || true)"

RUN_DIR="$REPO_ROOT/data/mlflow/run"
mkdir -p "$RUN_DIR" "$REPO_ROOT/data/mlflow/artifacts"

MLFLOW_PORT="${MLFLOW_PORT:-5000}"
GW_PORT="${POTENS_MLFLOW_PORT:-5001}"
BE_PORT="${DEEPTUTOR_PORT:-8001}"
FE_PORT="${FRONTEND_PORT:-4001}"
FE_MODE="${FRONTEND_MODE:-prod}"
HOST="${POTENS_LOCAL_HOST:-127.0.0.1}"

ALLOWED="${MLFLOW_ALLOWED_HOSTS:-$HOST,localhost,$HOST:$MLFLOW_PORT,$HOST:$GW_PORT}"
DB_URI="${MLFLOW_BACKEND_STORE_URI:-sqlite:///$REPO_ROOT/data/mlflow/mlflow.db}"
ARTIFACTS="${MLFLOW_ARTIFACTS_DESTINATION:-$REPO_ROOT/data/mlflow/artifacts}"

# Env inherited by the gateway and backend. The service token is a machine
# credential, NOT a Potens account; identity travels in each trace's tag.
export DEEPTUTOR_MLFLOW_ENABLED="${DEEPTUTOR_MLFLOW_ENABLED:-true}"
export CODEBUDDY_SAFE_DELETE_ENABLED="${CODEBUDDY_SAFE_DELETE_ENABLED:-0}"
export MLFLOW_UPSTREAM="${MLFLOW_UPSTREAM:-http://$HOST:$MLFLOW_PORT}"
export POTENS_MLFLOW_EXPERIMENT="${POTENS_MLFLOW_EXPERIMENT:-potens}"
export POTENS_MLFLOW_SERVICE_USER="${POTENS_MLFLOW_SERVICE_USER:-svc-deeptutor}"
export POTENS_MLFLOW_SERVICE_TOKEN="${POTENS_MLFLOW_SERVICE_TOKEN:-${MLFLOW_TRACKING_PASSWORD:-}}"
export POTENS_MLFLOW_PUBLIC_URL="${POTENS_MLFLOW_PUBLIC_URL:-http://$HOST:$GW_PORT}"
export POTENS_AUTH_DIR="${POTENS_AUTH_DIR:-$REPO_ROOT/data/system/auth}"
export POTENS_AUTH_SETTINGS="${POTENS_AUTH_SETTINGS:-$REPO_ROOT/data/user/settings/auth.json}"
export MLFLOW_TRACKING_URI="${MLFLOW_TRACKING_URI:-http://$HOST:$GW_PORT}"
export MLFLOW_TRACKING_USERNAME="${MLFLOW_TRACKING_USERNAME:-$POTENS_MLFLOW_SERVICE_USER}"
export MLFLOW_TRACKING_PASSWORD="${MLFLOW_TRACKING_PASSWORD:-$POTENS_MLFLOW_SERVICE_TOKEN}"
export MLFLOW_EXPERIMENT_NAME="${MLFLOW_EXPERIMENT_NAME:-$POTENS_MLFLOW_EXPERIMENT}"
export DEEPTUTOR_MLFLOW_SERVER_URL="${DEEPTUTOR_MLFLOW_SERVER_URL:-http://$HOST:$MLFLOW_PORT}"
# sitecustomize.py lives here, but it must only be on the BACKEND's path:
# putting it on the gateway/MLflow processes' path makes them self-trace and
# deadlock waiting for a gateway that has not started yet.
BACKEND_PYTHONPATH="$OPS_DIR${PYTHONPATH:+;$PYTHONPATH}"

url_for() {
  case "$1" in
    mlflow)   echo "http://$HOST:$MLFLOW_PORT/health" ;;
    gateway)  echo "http://$HOST:$GW_PORT/health" ;;
    backend)  echo "http://$HOST:$BE_PORT/api/auth/status" ;;
    frontend) echo "http://$HOST:$FE_PORT/chat" ;;
  esac
}

port_for() {
  case "$1" in
    mlflow)   echo "$MLFLOW_PORT" ;;
    gateway)  echo "$GW_PORT" ;;
    backend)  echo "$BE_PORT" ;;
    frontend) echo "$FE_PORT" ;;
  esac
}

alive() {
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 4 --noproxy '*' "$(url_for "$1")" 2>/dev/null || true)"
  # 307 is expected once auth is enabled (frontend redirects to /login).
  [[ "$code" =~ ^(2[0-9][0-9]|30[0-9])$ ]]
}

launch() {
  local name="$1"; shift
  nohup "$@" >"$RUN_DIR/$name.log" 2>&1 &
  echo "  $name launching (log: $RUN_DIR/$name.log)"
}

wait_up() {
  local name="$1" tries="$2" i
  for ((i = 1; i <= tries; i++)); do
    alive "$name" && { echo "  $name ready"; return 0; }
    sleep 1
  done
  echo "  $name did not become ready; last lines of $RUN_DIR/$name.log:" >&2
  tail -n 20 "$RUN_DIR/$name.log" >&2 || true
  return 1
}

start_service() {
  local name="$1" tries="$2"; shift 2
  if alive "$name"; then
    echo "  $name already running (skip)"
    return 0
  fi
  launch "$name" "$@"
  wait_up "$name" "$tries"
}

start_frontend() {
  if alive frontend; then
    echo "  frontend already running (skip)"
    return 0
  fi
  if [[ "$FE_MODE" == "prod" && ! -f "$REPO_ROOT/web/.next/BUILD_ID" ]]; then
    echo "  no production build found; building once (a few minutes, log: $RUN_DIR/frontend-build.log)..."
    if (cd "$REPO_ROOT/web" && "$NODE" ./scripts/build.mjs) >"$RUN_DIR/frontend-build.log" 2>&1; then
      echo "  build done"
    else
      echo "  build FAILED (see $RUN_DIR/frontend-build.log); falling back to dev server"
      FE_MODE=dev
    fi
  fi
  if [[ "$FE_MODE" == "prod" ]]; then
    nohup bash -c "cd '$REPO_ROOT/web' && '$NODE' node_modules/next/dist/bin/next start -p '$FE_PORT' -H 0.0.0.0" \
      >"$RUN_DIR/frontend.log" 2>&1 &
  else
    nohup bash -c "cd '$REPO_ROOT/web' && '$NODE' node_modules/next/dist/bin/next dev -p '$FE_PORT' -H 0.0.0.0" \
      >"$RUN_DIR/frontend.log" 2>&1 &
  fi
  echo "  frontend launching (${FE_MODE} mode, log: $RUN_DIR/frontend.log)"
  wait_up frontend 90
}

start_all() {
  [[ -n "$UVX" ]] || { echo "uvx not found; needed to start MLflow server" >&2; exit 1; }
  echo "Starting local Potens + MLflow stack from $REPO_ROOT"
  start_service mlflow 150 "$UVX" mlflow server \
    --host "$HOST" --port "$MLFLOW_PORT" \
    --backend-store-uri "$DB_URI" \
    --artifacts-destination "$ARTIFACTS" \
    --allowed-hosts="$ALLOWED"
  start_service gateway 40 "$PY" -m uvicorn ops.mlflow.gateway.app:app \
    --host "$HOST" --port "$GW_PORT" --proxy-headers
  start_service backend 60 env PYTHONPATH="$BACKEND_PYTHONPATH" "$PY" -m deeptutor.api.run_server
  if [[ "${WITH_FRONTEND:-1}" != "0" && -n "$NODE" ]]; then
    start_frontend
  fi
  echo "Done. Gateway console: http://$HOST:$GW_PORT/"
}

stop_service() {
  local name="$1" port pid
  port="$(port_for "$name")"
  pid="$(netstat -ano 2>/dev/null | grep 'LISTENING' | grep ":$port " | head -1 | awk '{print $NF}')"
  if [[ -n "$pid" ]]; then
    taskkill //PID "$pid" //F //T >/dev/null 2>&1 || true
    echo "  $name stopped (pid $pid)"
  else
    echo "  $name not running"
  fi
}

stop_all() {
  echo "Stopping local stack"
  for name in frontend backend gateway mlflow; do
    stop_service "$name"
  done
}

status_all() {
  local name code
  printf '%-10s %-45s %s\n' SERVICE URL HTTP
  for name in mlflow gateway backend frontend; do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 --noproxy '*' "$(url_for "$name")" 2>/dev/null || true)"
    printf '%-10s %-45s %s\n' "$name" "$(url_for "$name")" "$code"
  done
}

# Stream all four service logs into the console with per-service prefixes.
# Services keep running in the background; Ctrl+C only detaches the log view.
# (Logs are also always available in $RUN_DIR/<service>.log.)
stream_logs() {
  local pids=() name
  echo
  echo "正在跟踪日志（Ctrl+C 退出跟踪，服务继续在后台运行；全停请执行 stop）..."
  for name in mlflow gateway backend frontend; do
    tail -n 20 -F "$RUN_DIR/$name.log" 2>/dev/null | sed -u "s/^/[$name] /" &
    pids+=("$!")
  done
  trap 'kill "${pids[@]}" 2>/dev/null; echo; echo "已退出日志跟踪，服务仍在运行。停止: bash ops/mlflow/deeptutor-traced.sh stop"; exit 0' INT TERM
  wait
}

case "${1:-start}" in
  start|up)     start_all; stream_logs ;;
  stop|down)    stop_all ;;
  restart)      stop_all; sleep 2; start_all; stream_logs ;;
  status)       status_all ;;
  *)
    echo "Usage: bash ops/mlflow/deeptutor-traced.sh {start|stop|restart|status}" >&2
    exit 2
    ;;
esac
