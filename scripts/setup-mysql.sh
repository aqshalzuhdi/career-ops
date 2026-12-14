#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROLE=""
CF_TCP_HOST=""
CF_TCP_PORT="3307"
INSTALL_LOCAL_MYSQL="0"
CF_TCP_ONLY="0"
RUN_MIGRATE="0"
DB_NAME="${MYSQL_DATABASE:-career_ops}"
DB_USER="${MYSQL_USER:-career_ops}"
DB_PASS="${MYSQL_PASSWORD:-}"
REPL_USER="${MYSQL_REPL_USER:-repl_user}"
REPL_PASS="${MYSQL_REPL_PASSWORD:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --role=*) ROLE="${1#*=}" ;;
    --role) ROLE="${2:-}"; shift ;;
    --cf-tcp-host=*) CF_TCP_HOST="${1#*=}" ;;
    --cf-tcp-host) CF_TCP_HOST="${2:-}"; shift ;;
    --cf-tcp-port=*) CF_TCP_PORT="${1#*=}" ;;
    --cf-tcp-port) CF_TCP_PORT="${2:-}"; shift ;;
    --install-local-mysql) INSTALL_LOCAL_MYSQL="1" ;;
    --cf-tcp-only) CF_TCP_ONLY="1" ;;
    --migrate) RUN_MIGRATE="1" ;;
    --db-name=*) DB_NAME="${1#*=}" ;;
    --db-user=*) DB_USER="${1#*=}" ;;
    --db-pass=*) DB_PASS="${1#*=}" ;;
    --repl-user=*) REPL_USER="${1#*=}" ;;
    --repl-pass=*) REPL_PASS="${1#*=}" ;;
    -h|--help)
      echo "Pemakaian:"
      echo "  Primary (VPS 1): bash scripts/setup-mysql.sh --role=primary [--migrate] [--db-pass=PASS] [--repl-pass=PASS]"
      echo "  Replica (VPS 2): bash scripts/setup-mysql.sh --role=replica --cf-tcp-host=mysql.domain.com [--cf-tcp-port=3307] [--cf-tcp-only | --install-local-mysql]"
      exit 0
      ;;
    *)
      echo "Flag tidak dikenal: $1"
      exit 1
      ;;
  esac
  shift
done

if [[ -z "$ROLE" ]]; then
  echo "Wajib isi --role=primary atau --role=replica"
  exit 1
fi

gen_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 16
  else
    head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

install_mysql_pkg() {
  if command -v mysqld >/dev/null 2>&1; then
    echo "MySQL server sudah terpasang."
    return
  fi
  echo "Menginstall mysql-server..."
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y mysql-server
}

start_mysql_daemon() {
  if mysqladmin ping --silent >/dev/null 2>&1; then
    return
  fi
  if command -v service >/dev/null 2>&1 && service mysql start >/dev/null 2>&1; then
    sleep 2
    return
  fi
  mkdir -p /var/run/mysqld
  chown -R mysql:mysql /var/run/mysqld /var/lib/mysql
  nohup mysqld_safe --user=mysql >/var/log/mysqld.log 2>&1 &
  for _ in $(seq 1 20); do
    if mysqladmin ping --silent >/dev/null 2>&1; then
      return
    fi
    sleep 1
  done
  echo "Gagal menyalakan MySQL daemon. Cek /var/log/mysqld.log"
  exit 1
}

write_env_mysql() {
  local host="$1"
  local port="$2"
  local pass="$3"
  local env_path="$ROOT_DIR/.env.mysql"
  cat > "$env_path" <<EOF
CAREER_OPS_STORAGE=mysql
MYSQL_HOST=$host
MYSQL_PORT=$port
MYSQL_DATABASE=$DB_NAME
MYSQL_USER=$DB_USER
MYSQL_PASSWORD=$pass
EOF
  chmod 600 "$env_path"
  echo "File konfigurasi disimpan ke $env_path"
}

start_cf_tcp_bridge() {
  local hostname="$1"
  local port="$2"
  if ! command -v cloudflared >/dev/null 2>&1; then
    echo "cloudflared tidak ditemukan. Install cloudflared terlebih dahulu."
    exit 1
  fi
  cat > /usr/local/bin/cf-mysql-tcp.sh <<EOF
#!/usr/bin/env bash
pgrep -f "cloudflared access tcp --hostname $hostname" >/dev/null || \
  nohup cloudflared access tcp --hostname "$hostname" --url "127.0.0.1:$port" >/var/log/cf-mysql-tcp.log 2>&1 &
EOF
  chmod +x /usr/local/bin/cf-mysql-tcp.sh
  /usr/local/bin/cf-mysql-tcp.sh
  sleep 2
  echo "Bridge Cloudflare TCP aktif di 127.0.0.1:$port -> $hostname"
}

if [[ "$ROLE" == "primary" ]]; then
  [[ -z "$DB_PASS" ]] && DB_PASS="$(gen_secret)"
  [[ -z "$REPL_PASS" ]] && REPL_PASS="$(gen_secret)"

  install_mysql_pkg

  cat > /etc/mysql/mysql.conf.d/99-career-ops-primary.cnf <<EOF
[mysqld]
server-id = 1
log_bin = mysql-bin
binlog_format = ROW
bind-address = 127.0.0.1
EOF

  start_mysql_daemon

  mysql -u root <<SQL
CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '$DB_USER'@'127.0.0.1' IDENTIFIED BY '$DB_PASS';
CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASS';
GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'127.0.0.1';
GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost';
CREATE USER IF NOT EXISTS '$REPL_USER'@'127.0.0.1' IDENTIFIED BY '$REPL_PASS';
CREATE USER IF NOT EXISTS '$REPL_USER'@'localhost' IDENTIFIED BY '$REPL_PASS';
GRANT REPLICATION SLAVE ON *.* TO '$REPL_USER'@'127.0.0.1';
GRANT REPLICATION SLAVE ON *.* TO '$REPL_USER'@'localhost';
FLUSH PRIVILEGES;
SQL

  mysql -u root "$DB_NAME" < "$ROOT_DIR/scripts/mysql-schema.sql"
  write_env_mysql "127.0.0.1" "3306" "$DB_PASS"

  if [[ "$RUN_MIGRATE" == "1" ]]; then
    node "$ROOT_DIR/scripts/migrate-files-to-mysql.mjs"
  fi

  echo ""
  echo "Setup MySQL Primary selesai."
  echo "Simpan kredensial berikut untuk setup Replica di VPS 2:"
  echo "  MYSQL_PASSWORD=$DB_PASS"
  echo "  MYSQL_REPL_USER=$REPL_USER"
  echo "  MYSQL_REPL_PASSWORD=$REPL_PASS"
  exit 0
fi

if [[ "$ROLE" == "replica" ]]; then
  if [[ -z "$CF_TCP_HOST" ]]; then
    echo "Untuk --role=replica wajib menyertakan --cf-tcp-host=<hostname-tcp-cloudflare>"
    exit 1
  fi
  if [[ -z "$DB_PASS" ]]; then
    echo "Wajib menyertakan --db-pass=<MYSQL_PASSWORD dari VPS 1>"
    exit 1
  fi

  start_cf_tcp_bridge "$CF_TCP_HOST" "$CF_TCP_PORT"
  write_env_mysql "127.0.0.1" "$CF_TCP_PORT" "$DB_PASS"

  if [[ "$CF_TCP_ONLY" == "1" || "$INSTALL_LOCAL_MYSQL" == "0" ]]; then
    echo "Mode Cloudflare TCP bridge aktif. Aplikasi VPS 2 langsung terhubung ke MySQL Primary via 127.0.0.1:$CF_TCP_PORT."
    exit 0
  fi

  if [[ -z "$REPL_PASS" ]]; then
    echo "Untuk --install-local-mysql wajib menyertakan --repl-pass=<MYSQL_REPL_PASSWORD dari VPS 1>"
    exit 1
  fi

  install_mysql_pkg
  cat > /etc/mysql/mysql.conf.d/99-career-ops-replica.cnf <<EOF
[mysqld]
server-id = 2
read_only = ON
relay_log = mysql-relay-bin
bind-address = 127.0.0.1
EOF
  start_mysql_daemon

  mysql -u root <<SQL
CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
STOP REPLICA;
CHANGE REPLICATION SOURCE TO
  SOURCE_HOST='127.0.0.1',
  SOURCE_PORT=$CF_TCP_PORT,
  SOURCE_USER='$REPL_USER',
  SOURCE_PASSWORD='$REPL_PASS',
  GET_SOURCE_PUBLIC_KEY=1;
START REPLICA;
SQL
  echo "MySQL Replica lokal aktif dan melakukan sinkronisasi asinkron via Cloudflare TCP 127.0.0.1:$CF_TCP_PORT."
  exit 0
fi

echo "Nilai --role harus primary atau replica."
exit 1
