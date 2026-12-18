#!/usr/bin/env bash
set -u

REPO_DIR="/opt/career-ops"
CF_ENV_FILE="$REPO_DIR/.env.cf-failover"
CF_RECORD_CACHE="/tmp/co-cf-record-id"
TARGET_ROLE="${1:-}"

if [ "$TARGET_ROLE" != "vps1" ] && [ "$TARGET_ROLE" != "vps2" ]; then
  echo "Usage: $0 <vps1|vps2>" >&2
  exit 1
fi

if [ -f "$CF_ENV_FILE" ]; then
  while IFS= read -r raw_line || [ -n "$raw_line" ]; do
    line="$(echo "$raw_line" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
    [ -z "$line" ] && continue
    case "$line" in \#*) continue ;; esac
    case "$line" in
      *=*)
        k="${line%%=*}"
        v="${line#*=}"
        k="$(echo "$k" | sed 's/[[:space:]]*$//')"
        v="$(echo "$v" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
        v="${v#\"}"; v="${v%\"}"
        v="${v#\'}"; v="${v%\'}"
        if [ -n "$k" ] && [ -z "${!k:-}" ]; then
          export "$k=$v"
        fi
        ;;
    esac
  done < "$CF_ENV_FILE"
fi

if [ "$TARGET_ROLE" = "vps1" ]; then
  TARGET="${CF_TUNNEL_VPS1_TARGET:-}"
  LABEL="VPS 1"
else
  TARGET="${CF_TUNNEL_VPS2_TARGET:-}"
  LABEL="VPS 2"
fi

if [ -z "${CF_API_TOKEN:-}" ] || [ -z "${CF_ZONE_ID:-}" ] || [ -z "${CF_DNS_NAME:-}" ] || [ -z "$TARGET" ]; then
  echo "[co-dns-switch] Konfigurasi .env.cf-failover tidak lengkap untuk ${LABEL}." >&2
  exit 1
fi

REC_ID="${CF_DNS_RECORD_ID:-}"
if [ -z "$REC_ID" ] && [ -f "$CF_RECORD_CACHE" ]; then
  REC_ID="$(tr -d '[:space:]' < "$CF_RECORD_CACHE")"
fi

if [ -z "$REC_ID" ]; then
  LOOKUP_JSON="$(curl -sS --max-time 10 \
    -H "Authorization: Bearer ${CF_API_TOKEN}" \
    -H "Content-Type: application/json" \
    "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/dns_records?type=CNAME&name=${CF_DNS_NAME}" 2>/dev/null || echo "")"
  REC_ID="$(python3 -c 'import json,sys
try:
 d=json.loads(sys.argv[1])
 r=d.get("result") or []
 print(r[0]["id"] if r else "")
except Exception:
 print("")' "$LOOKUP_JSON")"
  if [ -n "$REC_ID" ]; then
    printf '%s\n' "$REC_ID" > "$CF_RECORD_CACHE"
  else
    echo "[co-dns-switch] Gagal menemukan DNS Record ID untuk ${CF_DNS_NAME}." >&2
    exit 1
  fi
fi

PAYLOAD="$(python3 -c 'import json,sys
print(json.dumps({"type":"CNAME","name":sys.argv[1],"content":sys.argv[2],"ttl":1,"proxied":True}))' "$CF_DNS_NAME" "$TARGET")"
RESP="$(curl -sS --max-time 10 -X PATCH \
  -H "Authorization: Bearer ${CF_API_TOKEN}" \
  -H "Content-Type: application/json" \
  --data "$PAYLOAD" \
  "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/dns_records/${REC_ID}" 2>/dev/null || echo "")"
OK="$(python3 -c 'import json,sys
try:
 d=json.loads(sys.argv[1])
 print("1" if d.get("success") else "0")
except Exception:
 print("0")' "$RESP")"

if [ "$OK" = "1" ]; then
  echo "[co-dns-switch] DNS CNAME ${CF_DNS_NAME} berhasil dialihkan ke ${LABEL} (${TARGET})."
  exit 0
fi

echo "[co-dns-switch] Gagal mengalihkan DNS CNAME ${CF_DNS_NAME} ke ${LABEL}." >&2
exit 1
