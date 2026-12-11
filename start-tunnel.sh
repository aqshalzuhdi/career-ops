pkill -x cloudflared || true
nohup /usr/local/bin/cloudflared tunnel --no-autoupdate run --token "$(cat /opt/career-ops/.cloudflared-token)" > /opt/career-ops/cloudflared.log 2>&1 &
