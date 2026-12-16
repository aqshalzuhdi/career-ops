#!/usr/bin/env bash
set -u

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${HOME}/.local/bin"
if [ -d "${HOME}/.nvm/versions/node" ]; then
  NVM_BIN="$(ls -1d "${HOME}/.nvm/versions/node"/*/bin 2>/dev/null | tail -n 1 || true)"
  [ -n "$NVM_BIN" ] && export PATH="${NVM_BIN}:${PATH}"
fi

REPO_DIR="/opt/career-ops"
PORT="${PORT:-3090}"
BUILD_FLAG="/tmp/co-sync.building"
CO_RUN_CMD="/opt/career-ops/scripts/deploy/co-run.sh"

if [ -f "$BUILD_FLAG" ]; then
  if [ -n "$(find "$BUILD_FLAG" -mmin +15 2>/dev/null)" ]; then
    echo "[co-watchdog] Menghapus build flag stale (>15 menit)..."
    rm -f "$BUILD_FLAG"
  else
    exit 0
  fi
fi

if ! pgrep -f "$CO_RUN_CMD" >/dev/null 2>&1; then
  echo "[co-watchdog] co-run.sh tidak berjalan, memulai ulang..."
  nohup "$CO_RUN_CMD" >/dev/null 2>&1 &
  exit 0
fi

HTTP_CODE="$(curl -sS --max-time 5 -o /dev/null -w "%{http_code}" "http://127.0.0.1:${PORT}/login" 2>/dev/null || echo "000")"
case "$HTTP_CODE" in
  200|301|302|307|308|401)
    exit 0
    ;;
  *)
    echo "[co-watchdog] Healthcheck :${PORT} gagal (HTTP ${HTTP_CODE}) pada $(date -u +%Y-%m-%dT%H:%M:%SZ), me-restart ui-server..."
    pkill -9 -f "ui-server.mjs" >/dev/null 2>&1 || true
    pkill -9 -f "next-server" >/dev/null 2>&1 || true
    ;;
esac
