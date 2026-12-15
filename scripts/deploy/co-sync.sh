#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="/opt/career-ops"
LOCK_FILE="/tmp/co-sync.lock"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  exit 0
fi

cd "$REPO_DIR"
git fetch origin main --quiet

LOCAL_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse origin/main)"

if [ "$LOCAL_SHA" = "$REMOTE_SHA" ]; then
  exit 0
fi

echo "[co-sync] Updating $LOCAL_SHA -> $REMOTE_SHA"
git checkout -- web/package-lock.json 2>/dev/null || true
git checkout -B main origin/main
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
  pkill -9 -f "server.mjs" || true
  if ! pgrep -f "co-run.sh" >/dev/null 2>&1; then
    nohup /opt/career-ops/scripts/deploy/co-run.sh >/dev/null 2>&1 &
  fi
fi

echo "[co-sync] Done at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
