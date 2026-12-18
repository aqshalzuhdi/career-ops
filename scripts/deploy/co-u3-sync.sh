#!/usr/bin/env bash
set -euo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${HOME}/.local/bin"
if [ -d "${HOME}/.nvm/versions/node" ]; then
  NVM_BIN="$(ls -1d "${HOME}/.nvm/versions/node"/*/bin 2>/dev/null | tail -n 1 || true)"
  [ -n "$NVM_BIN" ] && export PATH="${NVM_BIN}:${PATH}"
fi

REPO_DIR="/opt/career-ops"
NODE_BIN="$(command -v node || echo /usr/bin/node)"

if [ -f /tmp/co-sync.building ]; then
  exit 0
fi

exec "${NODE_BIN}" "${REPO_DIR}/scripts/deploy/u3-sync-users.mjs" "$@"
