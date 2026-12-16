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
PORT="${PORT:-3090}"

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

if [ "$LOCAL_SHA" = "$REMOTE_SHA" ]; then
  exit 0
fi

CF_MANAGED_SYSTEMD=0
CF_CMD=""

if pidof systemd >/dev/null 2>&1 && systemctl is-active --quiet cloudflared 2>/dev/null; then
  CF_MANAGED_SYSTEMD=1
elif pgrep -xa "cloudflared" >/dev/null 2>&1; then
  CF_CMD="$(pgrep -xa "cloudflared" | head -n 1 | sed 's/^[0-9]* //')"
  if [ -n "$CF_CMD" ]; then
    printf '%s\n' "$CF_CMD" > "$CF_CMD_FILE"
  fi
elif [ -f "$CF_CMD_FILE" ]; then
  CF_CMD="$(cat "$CF_CMD_FILE")"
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
  if [ "$CF_MANAGED_SYSTEMD" -eq 1 ]; then
    systemctl start cloudflared || true
    echo "[co-sync] Cloudflare Tunnel (systemd) diaktifkan kembali (exit=$rc)."
  elif [ -n "$CF_CMD" ] && ! pgrep -x "cloudflared" >/dev/null 2>&1; then
    nohup bash -c "$CF_CMD" >> /tmp/co-cloudflared.log 2>&1 &
    echo "[co-sync] Cloudflare Tunnel diaktifkan kembali (exit=$rc)."
  fi
}

trap restore_cloudflared EXIT

rm -f "$BUILD_FLAG"
touch "$BUILD_FLAG"
if [ "$CF_MANAGED_SYSTEMD" -eq 1 ]; then
  echo "[co-sync] Menonaktifkan Cloudflare Tunnel (systemd) sementara..."
  systemctl stop cloudflared || true
elif [ -n "$CF_CMD" ]; then
  echo "[co-sync] Menonaktifkan Cloudflare Tunnel sementara selama pull & build..."
  pkill -x "cloudflared" || true
fi

echo "[co-sync] Updating $LOCAL_SHA -> $REMOTE_SHA at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
git reset --hard HEAD >/dev/null 2>&1 || true
git clean -fd web/src scripts >/dev/null 2>&1 || true
git checkout -f -B main origin/main
npm --prefix web install --no-audit --no-fund
rm -rf web/.next-staging
(cd "$REPO_DIR/web" && BUILD_DIST=".next-staging" RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack)
rm -rf web/.next-old
if [ -d web/.next ]; then
  mv web/.next web/.next-old
fi
mv web/.next-staging web/.next
rm -rf web/.next-old

if pidof systemd >/dev/null 2>&1 && systemctl is-enabled career-ops >/dev/null 2>&1; then
  systemctl restart career-ops
else
  pkill -9 -f "next-server" || true
  pkill -9 -f "ui-server.mjs" || true
  if ! pgrep -f "/opt/career-ops/scripts/deploy/co-run.sh" >/dev/null 2>&1; then
    nohup /opt/career-ops/scripts/deploy/co-run.sh >/dev/null 2>&1 &
  fi
fi

echo "[co-sync] Done at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
