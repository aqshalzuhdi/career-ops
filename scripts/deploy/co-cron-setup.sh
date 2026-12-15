#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="/opt/career-ops"
SYNC_CRON="*/5 * * * * /opt/career-ops/scripts/deploy/co-sync.sh >> /tmp/co-sync.log 2>&1"
WORKER_CRON="* * * * * flock -n /tmp/co-worker.lock node /opt/career-ops/scripts/mysql-queue-worker.mjs --once >> /tmp/co-worker.log 2>&1"
WATCHDOG_CRON="* * * * * flock -n /tmp/co-watchdog.lock /opt/career-ops/scripts/deploy/co-watchdog.sh >> /tmp/co-watchdog.log 2>&1"

if ! command -v crontab >/dev/null 2>&1; then
  apt-get update -qq && apt-get install -y -qq cron
fi

service cron start >/dev/null 2>&1 || /etc/init.d/cron start >/dev/null 2>&1 || true

CURRENT_CRON="$(crontab -l 2>/dev/null || true)"
NEW_CRON="$CURRENT_CRON"

if ! printf '%s\n' "$NEW_CRON" | grep -Fq "co-sync.sh"; then
  NEW_CRON="${NEW_CRON}"$'\n'"${SYNC_CRON}"
fi

if ! printf '%s\n' "$NEW_CRON" | grep -Fq "mysql-queue-worker.mjs"; then
  NEW_CRON="${NEW_CRON}"$'\n'"${WORKER_CRON}"
fi

if ! printf '%s\n' "$NEW_CRON" | grep -Fq "co-watchdog.sh"; then
  NEW_CRON="${NEW_CRON}"$'\n'"${WATCHDOG_CRON}"
fi

printf '%s\n' "$NEW_CRON" | sed '/^$/d' | crontab -

chmod +x "$REPO_DIR/scripts/deploy/co-run.sh" "$REPO_DIR/scripts/deploy/co-sync.sh" "$REPO_DIR/scripts/deploy/co-cron-setup.sh" "$REPO_DIR/scripts/deploy/co-watchdog.sh"

if ! pgrep -f "co-run.sh" >/dev/null 2>&1; then
  nohup "$REPO_DIR/scripts/deploy/co-run.sh" >/dev/null 2>&1 &
fi

echo "[co-cron-setup] Crontab and supervisor ready."
crontab -l
