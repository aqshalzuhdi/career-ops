#!/usr/bin/env bash
set -euo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${HOME}/.local/bin"
if [ -d "${HOME}/.nvm/versions/node" ]; then
  NVM_BIN="$(ls -1d "${HOME}/.nvm/versions/node"/*/bin 2>/dev/null | tail -n 1 || true)"
  [ -n "$NVM_BIN" ] && export PATH="${NVM_BIN}:${PATH}"
fi

REPO_DIR="/opt/career-ops"
LOCK_FILE="/tmp/co-sync.lock"
BUILD_FLAG="/tmp/co-sync.building"
CF_CMD_FILE="/tmp/co-cloudflared.cmd"
CF_CMD_FALLBACK_FILE="/tmp/co-cf.cmd"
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
PORT="${PORT:-3090}"
FORCE_SYNC=0
if [ "${1:-}" = "--force" ]; then
  FORCE_SYNC=1
fi

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  exit 0
fi

cd "$REPO_DIR"
timeout 60 git fetch origin main --quiet || {
  echo "[co-sync] git fetch gagal pada $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  exit 1
}

LOCAL_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse origin/main)"

BUILT_SHA_FILE="$REPO_DIR/web/.next/.co-built-sha"
BUILT_SHA=""
[ -f "$BUILT_SHA_FILE" ] && BUILT_SHA="$(cat "$BUILT_SHA_FILE" 2>/dev/null || true)"

if [ ! -f "$REPO_DIR/web/.next/BUILD_ID" ] || \
   [ "$BUILT_SHA" != "$REMOTE_SHA" ] || \
   [ ! -d "$REPO_DIR/web/node_modules/mysql2" ] || \
   [ ! -d "$REPO_DIR/web/node_modules/@wcalmels/h47-token-optimizer" ] || \
   [ ! -d "$REPO_DIR/web/node_modules/@tailwindcss/postcss" ]; then
  FORCE_SYNC=1
fi

if [ "$LOCAL_SHA" = "$REMOTE_SHA" ] && [ "$FORCE_SYNC" -eq 0 ]; then
  exit 0
fi

if { [ "${CO_STANDBY:-0}" = "1" ] || [ -f "$REPO_DIR/.co-standby" ]; } && [ -f "/tmp/co-failover.active" ]; then
  HEALTH_URL="${PRIMARY_HEALTH_URL:-}"
  if [ -z "$HEALTH_URL" ] && [ -f "$REPO_DIR/.co-primary-health-url" ]; then
    HEALTH_URL="$(tr -d '[:space:]' < "$REPO_DIR/.co-primary-health-url")"
  fi
  [ -z "$HEALTH_URL" ] && HEALTH_URL="https://health1-career-ops.asal.my.id/login"
  PRIMARY_CODE="$(curl -sS --max-time 6 -o /dev/null -w "%{http_code}" "$HEALTH_URL" 2>/dev/null || echo "000")"
  case "$PRIMARY_CODE" in
    200|301|302|307|308|401)
      echo "[co-sync] Failover aktif tetapi VPS 1 sehat (HTTP ${PRIMARY_CODE}), mencoba failback ke VPS 1 sebelum build..."
      if [ -x "$REPO_DIR/scripts/deploy/co-failover.sh" ]; then
        FAILBACK_THRESHOLD=1 "$REPO_DIR/scripts/deploy/co-failover.sh" >> /tmp/co-failover.log 2>&1 || true
      fi
      if [ -f "/tmp/co-failover.active" ]; then
        echo "[co-sync] Failback belum selesai (/tmp/co-failover.active masih ada), menunda build."
        exit 0
      fi
      ;;
    *)
      echo "[co-sync] Failover aktif dan VPS 1 masih down (HTTP ${PRIMARY_CODE}), menunda build agar trafik live tetap aman."
      exit 0
      ;;
  esac
fi

CF_MANAGED_SYSTEMD=0
CF_CMD=""

if pidof systemd >/dev/null 2>&1 && systemctl is-active --quiet cloudflared 2>/dev/null; then
  CF_MANAGED_SYSTEMD=1
elif [ -s "$CF_CMD_FILE" ]; then
  CF_CMD="$(cat "$CF_CMD_FILE")"
elif [ -s "$CF_CMD_FALLBACK_FILE" ]; then
  CF_CMD="$(cat "$CF_CMD_FALLBACK_FILE")"
elif pgrep -xa "cloudflared" >/dev/null 2>&1; then
  CF_CMD="$(pgrep -xa "cloudflared" | head -n 1 | sed 's/^[0-9]* //')"
  if [ -n "$CF_CMD" ]; then
    printf '%s\n' "$CF_CMD" > "$CF_CMD_FILE"
  fi
fi

restore_cloudflared() {
  local rc=$?
  rm -f "$BUILD_FLAG"
  for _ in $(seq 1 30); do
    code="$(curl -sS --max-time 2 -o /dev/null -w "%{http_code}" "http://127.0.0.1:${PORT}/login" 2>/dev/null || echo "000")"
    case "$code" in
      200|301|302|307|308|401) break ;;
    esac
    sleep 1
  done
  if { [ "${CO_STANDBY:-0}" = "1" ] || [ -f "$REPO_DIR/.co-standby" ]; } && [ ! -f "/tmp/co-failover.active" ] && [ "${WARM_STANDBY:-1}" != "1" ]; then
    echo "[co-sync] Mode cold standby aktif (VPS 1 normal), tunnel VPS 2 dibiarkan mati (exit=$rc)."
    return 0
  fi
  if [ "$CF_MANAGED_SYSTEMD" -eq 1 ]; then
    systemctl start cloudflared || true
    echo "[co-sync] Cloudflare Tunnel (systemd) diaktifkan kembali (exit=$rc)."
  elif [ -n "$CF_CMD" ] && ! pgrep -x "cloudflared" >/dev/null 2>&1; then
    nohup bash -c "$CF_CMD" >> /tmp/co-cloudflared.log 2>&1 9>&- &
    echo "[co-sync] Cloudflare Tunnel diaktifkan kembali (exit=$rc)."
  fi
  if [ "${CO_STANDBY:-0}" != "1" ] && [ ! -f "$REPO_DIR/.co-standby" ] && [ -x "$REPO_DIR/scripts/deploy/co-dns-switch.sh" ] && [ -f "$REPO_DIR/.env.cf-failover" ]; then
    sleep 2
    "$REPO_DIR/scripts/deploy/co-dns-switch.sh" vps1 || true
  fi
}

trap restore_cloudflared EXIT

rm -f "$BUILD_FLAG"
touch "$BUILD_FLAG"
if [ "${CO_STANDBY:-0}" != "1" ] && [ ! -f "$REPO_DIR/.co-standby" ] && [ -x "$REPO_DIR/scripts/deploy/co-dns-switch.sh" ] && [ -f "$REPO_DIR/.env.cf-failover" ]; then
  echo "[co-sync] Mengalihkan DNS instan ke VPS 2 sebelum build VPS 1..."
  "$REPO_DIR/scripts/deploy/co-dns-switch.sh" vps2 || true
  sleep 2
fi
if [ "$CF_MANAGED_SYSTEMD" -eq 1 ]; then
  echo "[co-sync] Menonaktifkan Cloudflare Tunnel (systemd) sementara..."
  systemctl stop cloudflared || true
elif [ -n "$CF_CMD" ]; then
  echo "[co-sync] Menonaktifkan Cloudflare Tunnel sementara selama pull & build..."
  pkill -x "cloudflared" || true
fi

echo "[co-sync] Syncing $LOCAL_SHA -> $REMOTE_SHA (force=$FORCE_SYNC) at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
git reset --hard origin/main >/dev/null 2>&1 || true
git clean -fd web/src scripts >/dev/null 2>&1 || true
git checkout -f -B main origin/main

ensure_deps() {
  if ! npm --prefix web install --no-audit --no-fund || \
     [ ! -d "$REPO_DIR/web/node_modules/mysql2" ] || \
     [ ! -d "$REPO_DIR/web/node_modules/@wcalmels/h47-token-optimizer" ] || \
     [ ! -d "$REPO_DIR/web/node_modules/@tailwindcss/postcss" ]; then
    echo "[co-sync] node_modules tidak lengkap/gagal, menghapus & npm ci paksa..."
    rm -rf "$REPO_DIR/web/node_modules"
    npm --prefix web ci --no-audit --no-fund
  fi
}

ensure_deps

ensure_sshpass() {
  if ! command -v sshpass >/dev/null 2>&1; then
    if command -v apt-get >/dev/null 2>&1; then
      echo "[co-sync] Installing sshpass for password SSH provisioning..."
      (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq sshpass) >/dev/null 2>&1 || true
    fi
  fi
}

ensure_sshpass

run_build() {
  rm -rf "$REPO_DIR/web/.next-staging"
  (cd "$REPO_DIR/web" && npm run test:guard && BUILD_DIST=".next-staging" RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack)
}

if ! run_build; then
  echo "[co-sync] Build gagal, melakukan hard reset + clean node_modules + rebuild paksa..."
  git reset --hard origin/main
  rm -rf "$REPO_DIR/web/.next" "$REPO_DIR/web/.next-staging" "$REPO_DIR/web/.next-old" "$REPO_DIR/web/node_modules"
  npm --prefix web ci --no-audit --no-fund
  run_build
fi

printf '%s\n' "$REMOTE_SHA" > "$REPO_DIR/web/.next-staging/.co-built-sha"
rm -rf web/.next-old
if [ -d web/.next ]; then
  mv web/.next web/.next-old
fi
mv web/.next-staging web/.next
rm -rf web/.next-old
rm -f /tmp/co-watchdog.failcount

if pidof systemd >/dev/null 2>&1 && systemctl is-enabled career-ops >/dev/null 2>&1; then
  systemctl restart career-ops
else
  pkill -9 -f "web/server.mjs" >/dev/null 2>&1 || true
  pkill -9 -f "next/dist/bin/next" >/dev/null 2>&1 || true
  pkill -9 -f "next-server" >/dev/null 2>&1 || true
  pkill -9 -f "ui-server.mjs" >/dev/null 2>&1 || true
  if ! pgrep -f "/opt/career-ops/scripts/deploy/co-run.sh" >/dev/null 2>&1; then
    nohup /opt/career-ops/scripts/deploy/co-run.sh >/dev/null 2>&1 9>&- &
  fi
fi

rotate_logs
echo "[co-sync] Done at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
