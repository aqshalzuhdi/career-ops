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
FAIL_FILE="/tmp/co-watchdog.failcount"
CO_RUN_CMD="/opt/career-ops/scripts/deploy/co-run.sh"
CO_SYNC_CMD="/opt/career-ops/scripts/deploy/co-sync.sh"
MAX_LOG_BYTES=$((10 * 1024 * 1024))

rotate_logs() {
  for lf in /tmp/co.log /tmp/co-sync.log /tmp/co-worker.log /tmp/co-watchdog.log /tmp/co-cloudflared.log /tmp/cloudflared.log; do
    [ -f "$lf" ] || continue
    local sz
    sz="$(wc -c < "$lf" 2>/dev/null || echo 0)"
    if [ "$sz" -gt "$MAX_LOG_BYTES" ]; then
      cp -f "$lf" "${lf}.1" 2>/dev/null || true
      : > "$lf"
    fi
  done
}
rotate_logs

if [ -f "$BUILD_FLAG" ]; then
  if [ -n "$(find "$BUILD_FLAG" -mmin +15 2>/dev/null)" ]; then
    echo "[co-watchdog] Menghapus build flag stale (>15 menit)..."
    rm -f "$BUILD_FLAG"
  else
    exit 0
  fi
fi

if [ ! -f "$REPO_DIR/web/.next/BUILD_ID" ] || [ ! -d "$REPO_DIR/web/node_modules/mysql2" ]; then
  echo "[co-watchdog] Build/node_modules rusak, memicu co-sync.sh --force..."
  nohup "$CO_SYNC_CMD" --force >> /tmp/co-sync.log 2>&1 &
  exit 0
fi

if ! pgrep -f "$CO_RUN_CMD" >/dev/null 2>&1; then
  echo "[co-watchdog] co-run.sh tidak berjalan, memulai ulang..."
  nohup "$CO_RUN_CMD" >/dev/null 2>&1 &
  exit 0
fi

HTTP_CODE="$(curl -sS --max-time 5 -o /dev/null -w "%{http_code}" "http://127.0.0.1:${PORT}/login" 2>/dev/null || echo "000")"
case "$HTTP_CODE" in
  200|301|302|307|308|401)
    rm -f "$FAIL_FILE"
    exit 0
    ;;
  *)
    FAILS=0
    [ -f "$FAIL_FILE" ] && FAILS="$(cat "$FAIL_FILE" 2>/dev/null || echo 0)"
    FAILS=$((FAILS + 1))
    echo "$FAILS" > "$FAIL_FILE"
    echo "[co-watchdog] Healthcheck :${PORT} gagal (${FAILS}x, HTTP ${HTTP_CODE}) pada $(date -u +%Y-%m-%dT%H:%M:%SZ), me-restart ui-server..."
    pkill -9 -f "web/server.mjs" >/dev/null 2>&1 || true
    pkill -9 -f "next/dist/bin/next" >/dev/null 2>&1 || true
    pkill -9 -f "next-server" >/dev/null 2>&1 || true
    pkill -9 -f "ui-server.mjs" >/dev/null 2>&1 || true
    if [ "$FAILS" -ge 3 ]; then
      echo "[co-watchdog] Gagal 3x berturut-turut, memicu hard reset & build paksa (co-sync.sh --force)..."
      rm -f "$FAIL_FILE"
      nohup "$CO_SYNC_CMD" --force >> /tmp/co-sync.log 2>&1 &
    fi
    ;;
esac
