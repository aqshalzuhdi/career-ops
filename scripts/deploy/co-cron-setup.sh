#!/usr/bin/env bash
set -euo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${HOME}/.local/bin"
if [ -d "${HOME}/.nvm/versions/node" ]; then
  NVM_BIN="$(ls -1d "${HOME}/.nvm/versions/node"/*/bin 2>/dev/null | tail -n 1 || true)"
  [ -n "$NVM_BIN" ] && export PATH="${NVM_BIN}:${PATH}"
fi

REPO_DIR="/opt/career-ops"
NODE_BIN="$(command -v node || echo /usr/bin/node)"
SYNC_CRON="*/5 * * * * /opt/career-ops/scripts/deploy/co-sync.sh >> /tmp/co-sync.log 2>&1"
WORKER_CRON="* * * * * [ ! -f /tmp/co-sync.building ] && flock -n /tmp/co-worker.lock ${NODE_BIN} /opt/career-ops/scripts/mysql-queue-worker.mjs --once >> /tmp/co-worker.log 2>&1"
WATCHDOG_CRON="* * * * * flock -n /tmp/co-watchdog.lock /opt/career-ops/scripts/deploy/co-watchdog.sh >> /tmp/co-watchdog.log 2>&1"
U3_SYNC_CRON="*/2 * * * * flock -n /tmp/co-u3-sync.lock /opt/career-ops/scripts/deploy/co-u3-sync.sh >> /tmp/co-u3-sync.log 2>&1"

if ! command -v crontab >/dev/null 2>&1; then
  apt-get update -qq && apt-get install -y -qq cron
fi

service cron start >/dev/null 2>&1 || /etc/init.d/cron start >/dev/null 2>&1 || true

CURRENT_CRON="$(crontab -l 2>/dev/null || true)"
NEW_CRON="$(printf '%s\n' "$CURRENT_CRON" | grep -v "co-sync.sh" | grep -v "mysql-queue-worker.mjs" | grep -v "co-watchdog.sh" | grep -v "co-u3-sync.sh" || true)"
NEW_CRON="${NEW_CRON}"

printf '%s\n' "$NEW_CRON" | sed '/^$/d' | crontab -

chmod +x "$REPO_DIR/scripts/deploy/co-run.sh" "$REPO_DIR/scripts/deploy/co-sync.sh" "$REPO_DIR/scripts/deploy/co-cron-setup.sh" "$REPO_DIR/scripts/deploy/co-watchdog.sh" "$REPO_DIR/scripts/deploy/co-u3-sync.sh" "$REPO_DIR/scripts/deploy/u3-sync-users.mjs"

if ! pgrep -f "/opt/career-ops/scripts/deploy/co-run.sh" >/dev/null 2>&1; then
  nohup "$REPO_DIR/scripts/deploy/co-run.sh" >/dev/null 2>&1 &
fi

echo "[co-cron-setup] Crontab and supervisor ready."
crontab -l
\n'"${SYNC_CRON}"

printf '%s\n' "$NEW_CRON" | sed '/^$/d' | crontab -

chmod +x "$REPO_DIR/scripts/deploy/co-run.sh" "$REPO_DIR/scripts/deploy/co-sync.sh" "$REPO_DIR/scripts/deploy/co-cron-setup.sh" "$REPO_DIR/scripts/deploy/co-watchdog.sh"

if ! pgrep -f "/opt/career-ops/scripts/deploy/co-run.sh" >/dev/null 2>&1; then
  nohup "$REPO_DIR/scripts/deploy/co-run.sh" >/dev/null 2>&1 &
fi

echo "[co-cron-setup] Crontab and supervisor ready."
crontab -l
\n'"${WORKER_CRON}"

printf '%s\n' "$NEW_CRON" | sed '/^$/d' | crontab -

chmod +x "$REPO_DIR/scripts/deploy/co-run.sh" "$REPO_DIR/scripts/deploy/co-sync.sh" "$REPO_DIR/scripts/deploy/co-cron-setup.sh" "$REPO_DIR/scripts/deploy/co-watchdog.sh"

if ! pgrep -f "/opt/career-ops/scripts/deploy/co-run.sh" >/dev/null 2>&1; then
  nohup "$REPO_DIR/scripts/deploy/co-run.sh" >/dev/null 2>&1 &
fi

echo "[co-cron-setup] Crontab and supervisor ready."
crontab -l
\n'"${WATCHDOG_CRON}"

printf '%s\n' "$NEW_CRON" | sed '/^$/d' | crontab -

chmod +x "$REPO_DIR/scripts/deploy/co-run.sh" "$REPO_DIR/scripts/deploy/co-sync.sh" "$REPO_DIR/scripts/deploy/co-cron-setup.sh" "$REPO_DIR/scripts/deploy/co-watchdog.sh"

if ! pgrep -f "/opt/career-ops/scripts/deploy/co-run.sh" >/dev/null 2>&1; then
  nohup "$REPO_DIR/scripts/deploy/co-run.sh" >/dev/null 2>&1 &
fi

echo "[co-cron-setup] Crontab and supervisor ready."
crontab -l
\n'"${U3_SYNC_CRON}"

printf '%s\n' "$NEW_CRON" | sed '/^$/d' | crontab -

chmod +x "$REPO_DIR/scripts/deploy/co-run.sh" "$REPO_DIR/scripts/deploy/co-sync.sh" "$REPO_DIR/scripts/deploy/co-cron-setup.sh" "$REPO_DIR/scripts/deploy/co-watchdog.sh"

if ! pgrep -f "/opt/career-ops/scripts/deploy/co-run.sh" >/dev/null 2>&1; then
  nohup "$REPO_DIR/scripts/deploy/co-run.sh" >/dev/null 2>&1 &
fi

echo "[co-cron-setup] Crontab and supervisor ready."
crontab -l
