#!/usr/bin/env bash
set -u

REPO_DIR="/opt/career-ops"
PORT="${PORT:-3090}"
BUILD_FLAG="/tmp/co-sync.building"

if [ -f "$BUILD_FLAG" ]; then
  exit 0
fi

if ! pgrep -f "co-run.sh" >/dev/null 2>&1; then
  echo "[co-watchdog] co-run.sh tidak berjalan, memulai ulang..."
  nohup "$REPO_DIR/scripts/deploy/co-run.sh" >/dev/null 2>&1 &
  exit 0
fi

if ! curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
  echo "[co-watchdog] Healthcheck :${PORT} gagal pada $(date -u +%Y-%m-%dT%H:%M:%SZ), me-restart ui-server..."
  pkill -f "ui-server.mjs" >/dev/null 2>&1 || true
  pkill -f "next-server" >/dev/null 2>&1 || true
fi
