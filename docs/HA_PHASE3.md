# Phase 3: High Availability, Auto-Restart & State Sync

Phase 3 completes multi-VPS readiness across VPS 1 and VPS 2:

1. **Assistant Chats & Scheduled Store Sync**: `web/src/lib/user-text-sync.ts` now includes `.career-ops-web/` (assistant chat history and scheduled job metadata) in `co_user_text_files` MySQL sync.
2. **Health Check Endpoint**: `GET /api/health` checks MySQL connectivity (`SELECT 1`) and U3 configuration, returning HTTP `200` when healthy or `503` when MySQL is unreachable.
3. **Systemd Daemon (`scripts/deploy/career-ops.service`)**: Keeps `ui-server.mjs` running on port `3090` with automatic restart on crash or reboot (`CAREER_OPS_SCHEDULER=external`, `NODE_OPTIONS=--max-old-space-size=512`).
4. **Failover Auto-Sync (`scripts/deploy/co-sync.sh`)**: Checks `origin/main`, installs dependencies before building, clears `web/.next`, rebuilds, and restarts `career-ops.service`.

## Install Systemd Service (VPS 1 & VPS 2)

```bash
cp /opt/career-ops/scripts/deploy/career-ops.service /etc/systemd/system/career-ops.service
pkill -9 -f "next-server" || true; pkill -9 -f "server.mjs" || true
systemctl daemon-reload && systemctl enable --now career-ops
```

## Enable Auto-Sync Cron on VPS 2

```bash
chmod +x /opt/career-ops/scripts/deploy/co-sync.sh
(crontab -l 2>/dev/null; echo "*/5 * * * * /opt/career-ops/scripts/deploy/co-sync.sh >> /tmp/co-sync.log 2>&1") | crontab -
```
