#!/usr/bin/env bash
set -u

exec 9>/tmp/co-run.lock
if ! flock -n 9; then
  exit 0
fi

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${HOME}/.local/bin"
if [ -d "${HOME}/.nvm/versions/node" ]; then
  NVM_BIN="$(ls -1d "${HOME}/.nvm/versions/node"/*/bin 2>/dev/null | tail -n 1 || true)"
  [ -n "$NVM_BIN" ] && export PATH="${NVM_BIN}:${PATH}"
fi

REPO_DIR="/opt/career-ops"
cd "$REPO_DIR" || exit 1

export PORT="${PORT:-3090}"
export CAREER_OPS_MULTI_USER="${CAREER_OPS_MULTI_USER:-1}"
export CAREER_OPS_SCHEDULER="${CAREER_OPS_SCHEDULER:-external}"
export CAREER_OPS_WEB_ALLOWED_HOSTS="${CAREER_OPS_WEB_ALLOWED_HOSTS:-career.asal.my.id,health1-career-ops.asal.my.id,localhost}"
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=512}"
export UV_THREADPOOL_SIZE="${UV_THREADPOOL_SIZE:-2}"

# Load .env.agent globally so both ui-server.mjs and server-control-agent.mjs know the real node ID
if [ -f "/opt/career-ops/.env.agent" ]; then
  set -a
  # shellcheck disable=SC1090
  . "/opt/career-ops/.env.agent"
  set +a
fi

NODE_BIN="$(command -v node || echo /usr/bin/node)"

# Optional auto-start loop for server-control-agent.mjs (reads .env.agent if present)
AGENT_SCRIPT="/opt/career-ops/web/scripts/server-control-agent.mjs"
AGENT_ENV="/opt/career-ops/.env.agent"
if [ -f "$AGENT_SCRIPT" ] && [ "${CAREER_OPS_DISABLE_AGENT:-0}" != "1" ]; then
  (
    exec 8>/tmp/co-agent.lock
    flock -n 8 || exit 0
    if [ -f "$AGENT_ENV" ]; then
      set -a
      # shellcheck disable=SC1090
      . "$AGENT_ENV"
      set +a
    fi
    export CAREER_OPS_NODE_ID="${CAREER_OPS_NODE_ID:-vps-1}"
    AGENT_INTERVAL="${CAREER_OPS_AGENT_INTERVAL_SEC:-30}"
    echo "[co-run] Starting server-control-agent loop (node=${CAREER_OPS_NODE_ID}, bin=${NODE_BIN}, interval=${AGENT_INTERVAL}s)" >> /tmp/co-agent.log
    while true; do
      "$NODE_BIN" "$AGENT_SCRIPT" --once >> /tmp/co-agent.log 2>&1 8>&- || true
      sleep "$AGENT_INTERVAL"
    done
  ) &
fi

# Auto-start keep-alive loop for scheduled-jobs-runner.mjs (independent of OS cron)
SCHEDULER_SCRIPT="/opt/career-ops/web/scripts/scheduled-jobs-runner.mjs"
if [ -f "$SCHEDULER_SCRIPT" ] && [ "${CAREER_OPS_DISABLE_SCHEDULER_LOOP:-0}" != "1" ]; then
  (
    exec 7>/tmp/co-scheduler-loop.lock
    flock -n 7 || exit 0
    SCHED_INTERVAL="${CAREER_OPS_SCHEDULER_INTERVAL_SEC:-60}"
    echo "[co-run] Starting scheduled-jobs-runner loop (bin=${NODE_BIN}, interval=${SCHED_INTERVAL}s)" >> /tmp/co-scheduler.log
    while true; do
      if [ ! -f /tmp/co-sync.building ]; then
        flock -n /tmp/co-scheduler.lock "$NODE_BIN" "$SCHEDULER_SCRIPT" --once >> /tmp/co-scheduler.log 2>&1 7>&- || true
      fi
      sleep "$SCHED_INTERVAL"
    done
  ) &
fi

while true; do
  pkill -9 -f "web/server.mjs" >/dev/null 2>&1 || true
  pkill -9 -f "next/dist/bin/next" >/dev/null 2>&1 || true
  pkill -9 -f "next-server" >/dev/null 2>&1 || true
  echo "[co-run] Starting ui-server.mjs at $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> /tmp/co.log
  "$NODE_BIN" /opt/career-ops/ui-server.mjs >> /tmp/co.log 2>&1 9>&- || true
  echo "[co-run] Process exited, restarting in 3s..." >> /tmp/co.log
  sleep 3
done
