#!/usr/bin/env bash
set -u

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
export CAREER_OPS_WEB_ALLOWED_HOSTS="${CAREER_OPS_WEB_ALLOWED_HOSTS:-career.asal.my.id,localhost}"
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=512}"
export UV_THREADPOOL_SIZE="${UV_THREADPOOL_SIZE:-2}"

while true; do
  echo "[co-run] Starting ui-server.mjs at $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> /tmp/co.log
  node /opt/career-ops/ui-server.mjs >> /tmp/co.log 2>&1 || true
  echo "[co-run] Process exited, restarting in 3s..." >> /tmp/co.log
  sleep 3
done
