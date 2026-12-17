#!/usr/bin/env bash
set -u

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${HOME}/.local/bin"
if [ -d "${HOME}/.nvm/versions/node" ]; then
  NVM_BIN="$(ls -1d "${HOME}/.nvm/versions/node"/*/bin 2>/dev/null | tail -n 1 || true)"
  [ -n "$NVM_BIN" ] && export PATH="${NVM_BIN}:${PATH}"
fi

REPO_DIR="/opt/career-ops"
STANDBY_FLAG="$REPO_DIR/.co-standby"
ACTIVE_FLAG="/tmp/co-failover.active"
BUILD_FLAG="/tmp/co-sync.building"
FAIL_FILE="/tmp/co-failover.failcount"
OK_FILE="/tmp/co-failover.okcount"
LOCK_FILE="/tmp/co-failover.lock"
CF_CMD_FILE="/tmp/co-cloudflared.cmd"
CF_CMD_FALLBACK_FILE="/tmp/co-cf.cmd"
HEALTH_URL_FILE="$REPO_DIR/.co-primary-health-url"
PORT="${PORT:-3090}"
FAILOVER_THRESHOLD="${FAILOVER_THRESHOLD:-2}"
FAILBACK_THRESHOLD="${FAILBACK_THRESHOLD:-3}"
MAX_LOG_BYTES=$((10 * 1024 * 1024))

if [ "${CO_STANDBY:-0}" != "1" ] && [ ! -f "$STANDBY_FLAG" ]; then
  exit 0
fi

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  exit 0
fi

rotate_log() {
  local lf="/tmp/co-failover.log"
  [ -f "$lf" ] || return 0
  local sz
  sz="$(wc -c < "$lf" 2>/dev/null || echo 0)"
  if [ "$sz" -gt "$MAX_LOG_BYTES" ]; then
    cp -f "$lf" "${lf}.1" 2>/dev/null || true
    : > "$lf"
  fi
}
rotate_log

PRIMARY_HEALTH_URL="${PRIMARY_HEALTH_URL:-}"
if [ -z "$PRIMARY_HEALTH_URL" ] && [ -f "$HEALTH_URL_FILE" ]; then
  PRIMARY_HEALTH_URL="$(tr -d '[:space:]' < "$HEALTH_URL_FILE")"
fi
if [ -z "$PRIMARY_HEALTH_URL" ]; then
  PRIMARY_HEALTH_URL="https://vps1-health.asal.my.id/login"
fi

get_cf_cmd() {
  if [ -f "$CF_CMD_FILE" ] && [ -s "$CF_CMD_FILE" ]; then
    cat "$CF_CMD_FILE"
  elif [ -f "$CF_CMD_FALLBACK_FILE" ] && [ -s "$CF_CMD_FALLBACK_FILE" ]; then
    cat "$CF_CMD_FALLBACK_FILE"
  fi
}

is_healthy_code() {
  case "$1" in
    200|301|302|307|308|401) return 0 ;;
    *) return 1 ;;
  esac
}

if pgrep -xa "cloudflared" >/dev/null 2>&1; then
  CUR_CF_CMD="$(pgrep -xa "cloudflared" | head -n 1 | sed 's/^[0-9]* //')"
  if [ -n "$CUR_CF_CMD" ]; then
    printf '%s\n' "$CUR_CF_CMD" > "$CF_CMD_FILE"
  fi
fi

CODE="$(curl -sS --max-time 6 -o /dev/null -w "%{http_code}" "$PRIMARY_HEALTH_URL" 2>/dev/null || echo "000")"
NOW="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

if is_healthy_code "$CODE"; then
  echo 0 > "$FAIL_FILE"
  OKS=0
  [ -f "$OK_FILE" ] && OKS="$(cat "$OK_FILE" 2>/dev/null || echo 0)"
  OKS=$((OKS + 1))
  echo "$OKS" > "$OK_FILE"

  if pgrep -x "cloudflared" >/dev/null 2>&1 || [ -f "$ACTIVE_FLAG" ]; then
    if [ "$OKS" -ge "$FAILBACK_THRESHOLD" ]; then
      echo "[co-failover] VPS 1 sehat ${OKS}x berturut-turut (HTTP ${CODE}) pada ${NOW}. Menonaktifkan tunnel VPS 2 (failback)..."
      pkill -x "cloudflared" >/dev/null 2>&1 || true
      rm -f "$ACTIVE_FLAG"
    else
      echo "[co-failover] VPS 1 sehat (${OKS}/${FAILBACK_THRESHOLD}, HTTP ${CODE}) pada ${NOW}, menunggu stabil sebelum failback."
    fi
  fi
  exit 0
fi

echo 0 > "$OK_FILE"
FAILS=0
[ -f "$FAIL_FILE" ] && FAILS="$(cat "$FAIL_FILE" 2>/dev/null || echo 0)"
FAILS=$((FAILS + 1))
echo "$FAILS" > "$FAIL_FILE"

if [ "$FAILS" -lt "$FAILOVER_THRESHOLD" ]; then
  echo "[co-failover] VPS 1 gagal (${FAILS}/${FAILOVER_THRESHOLD}, HTTP ${CODE}) pada ${NOW}, menunggu konfirmasi."
  exit 0
fi

if [ -f "$BUILD_FLAG" ]; then
  echo "[co-failover] VPS 1 down (HTTP ${CODE}) tetapi VPS 2 sedang build (${BUILD_FLAG}), menunda failover."
  exit 0
fi

LOCAL_CODE="$(curl -sS --max-time 4 -o /dev/null -w "%{http_code}" "http://127.0.0.1:${PORT}/login" 2>/dev/null || echo "000")"
if ! is_healthy_code "$LOCAL_CODE"; then
  echo "[co-failover] VPS 1 down (HTTP ${CODE}) tetapi VPS 2 lokal juga belum sehat (HTTP ${LOCAL_CODE}), tidak menyalakan tunnel."
  exit 0
fi

if ! pgrep -x "cloudflared" >/dev/null 2>&1; then
  CF_CMD="$(get_cf_cmd)"
  if [ -z "$CF_CMD" ]; then
    echo "[co-failover] GAGAL failover: file command tunnel (${CF_CMD_FILE} / ${CF_CMD_FALLBACK_FILE}) tidak ditemukan."
    exit 1
  fi
  echo "[co-failover] VPS 1 down ${FAILS}x (HTTP ${CODE}) pada ${NOW}. Mengaktifkan tunnel VPS 2 (failover)..."
  nohup bash -c "$CF_CMD" >> /tmp/co-cloudflared.log 2>&1 9>&- &
  touch "$ACTIVE_FLAG"
else
  touch "$ACTIVE_FLAG"
fi
