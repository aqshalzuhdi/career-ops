# Panduan Setup MySQL (Primary + Replica via Cloudflare TCP)

Panduan ini menjelaskan cara memindahkan data sistem multi-user (`users`, `roles`, `sessions`, `master_config`, `api_tokens`, dan `traffic_logs`) dari file JSON ke database **MySQL** untuk 2 VPS yang **tidak memiliki IP Public** menggunakan **Cloudflare Tunnel (TCP non-HTTP)**.

## Konsep Singkat (Untuk Pemula)
- **VPS 1 (Primary)**: Tempat database MySQL utama berjalan (`localhost:3306`). Semua proses tulis dan baca dari VPS 1 langsung ke sini.
- **Cloudflare Tunnel (TCP)**: Karena VPS tidak punya IP Public, VPS 1 mengekspos port `3306` lewat Cloudflare Tunnel sebagai alamat internal (misalnya `mysql-internal.asal.my.id`).
- **VPS 2 (Replica / Client)**: VPS 2 membuka jembatan lokal (`127.0.0.1:3307`) menggunakan `cloudflared access tcp` agar aplikasi di VPS 2 bisa terhubung ke MySQL VPS 1 seolah-olah berada di komputer yang sama. Jika ingin cadangan database lokal di VPS 2, tambahkan flag `--install-local-mysql` untuk mengaktifkan replikasi otomatis dari VPS 1 ke VPS 2.

---

## Langkah 1: Pasang Public Hostname TCP di Cloudflare Dashboard
Lakukan ini sekali saja di dashboard Cloudflare Zero Trust untuk Tunnel **VPS 1**:
1. Buka **Cloudflare Zero Trust** -> **Networks** -> **Tunnels**.
2. Pilih Tunnel milik **VPS 1**, lalu klik **Configure**.
3. Masuk ke tab **Public Hostname** -> klik **Add a public hostname**.
4. Isi pengaturan berikut:
   - **Subdomain**: `mysql-internal` (bebas, contoh: `mysql-internal.asal.my.id`)
   - **Domain**: pilih domain Anda (`asal.my.id`)
   - **Service Type**: pilih **`TCP`** (jangan HTTP/HTTPS)
   - **URL**: `localhost:3306`
5. Klik **Save hostname**.

---

## Langkah 2: Setup MySQL Primary di VPS 1
1. Tarik kode terbaru dan install dependensi web (`mysql2`):
   ```bash
   cd /opt/career-ops && git pull origin main && npm --prefix web install
   ```
2. Jalankan script setup otomatis untuk **VPS 1** sekaligus memindahkan data file `.ui-*` yang sudah ada ke MySQL (`--migrate`):
   ```bash
   cd /opt/career-ops && bash scripts/setup-mysql.sh --role=primary --migrate
   ```
3. Setelah selesai, script akan menampilkan 3 nilai penting di layar (dan menyimpan konfigurasi ke `/opt/career-ops/.env.mysql`):
   - `MYSQL_PASSWORD`
   - `MYSQL_REPL_USER` (default: `repl_user`)
   - `MYSQL_REPL_PASSWORD`
   **Catat `MYSQL_PASSWORD` dan `MYSQL_REPL_PASSWORD`** untuk dipakai di VPS 2.
4. Rebuild dan restart aplikasi di VPS 1:
   ```bash
   cd /opt/career-ops/web && rm -rf .next && RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
   ```
   ```bash
   pkill -9 -f "ui-server|next" || true && cd /opt/career-ops && NODE_OPTIONS="--max-old-space-size=512" UV_THREADPOOL_SIZE=2 nohup node ui-server.mjs >/tmp/co.log 2>&1 &
   ```

---

## Langkah 3: Setup Koneksi / Replica di VPS 2 (Via Cloudflare TCP)
1. Pastikan kode di VPS 2 sudah terbaru dan dependensi terpasang:
   ```bash
   cd /opt/career-ops && git pull origin main && npm --prefix web install
   ```
2. Pilih salah satu mode berikut sesuai kebutuhan:

### Opsi A (Paling Praktis): VPS 2 Konek Langsung ke MySQL Primary via Cloudflare TCP
VPS 2 tidak perlu install MySQL lokal, cukup membuka jembatan `cloudflared access tcp` di port `3307`:
```bash
cd /opt/career-ops && bash scripts/setup-mysql.sh --role=replica --cf-tcp-host=mysql-internal.asal.my.id --cf-tcp-port=3307 --cf-tcp-only --db-pass="ISI_MYSQL_PASSWORD_VPS1"
```

### Opsi B: VPS 2 Punya MySQL Replica Lokal (Async Replication)
Gunakan flag `--install-local-mysql` jika Anda ingin VPS 2 juga menginstall `mysql-server` lokal yang otomatis menyalin isi database dari VPS 1:
```bash
cd /opt/career-ops && bash scripts/setup-mysql.sh --role=replica --cf-tcp-host=mysql-internal.asal.my.id --cf-tcp-port=3307 --install-local-mysql --db-pass="ISI_MYSQL_PASSWORD_VPS1" --repl-pass="ISI_MYSQL_REPL_PASSWORD_VPS1"
```

3. Jaga jembatan Cloudflare TCP tetap hidup di background (jika container tanpa `cron`/`systemd`):
   ```bash
   nohup sh -c 'while true; do /usr/local/bin/cf-mysql-tcp.sh; sleep 30; done' >/dev/null 2>&1 &
   ```
4. Rebuild dan restart aplikasi di VPS 2 (atau biarkan `co-sync.sh` menjalankan rebuild otomatis).

---

## Daftar Flag `scripts/setup-mysql.sh`
| Flag | Fungsi |
| :--- | :--- |
| `--role=primary` | Menyiapkan MySQL Primary, binary log, user DB, dan user replikasi di VPS 1. |
| `--role=replica` | Menyiapkan VPS 2 untuk terhubung ke Primary via Cloudflare TCP. |
| `--cf-tcp-host=<domain>` | Hostname Cloudflare Tunnel bertipe **TCP** (wajib untuk `--role=replica`). |
| `--cf-tcp-port=<port>` | Port lokal jembatan Cloudflare TCP di VPS 2 (default `3307`). |
| `--cf-tcp-only` | Hanya menyalakan bridge Cloudflare TCP tanpa install MySQL lokal di VPS 2. |
| `--install-local-mysql` | Install MySQL lokal di VPS 2 dan aktifkan replikasi asinkron dari VPS 1. |
| `--migrate` | Impor data existing dari `.ui-*.json` dan `.ui-traffic.log` ke tabel MySQL. |
| `--db-pass=<pass>` | Password user aplikasi MySQL (`career_ops`). |
| `--repl-pass=<pass>` | Password user replikasi (`repl_user`). |

---

## Cek Status & Troubleshooting
- **Cek apakah jembatan Cloudflare TCP aktif di VPS 2**:
  ```bash
  pgrep -af "cloudflared access tcp" && ss -tulpn | grep 3307
  ```
- **Cek apakah replikasi MySQL lokal berjalan (jika memakai `--install-local-mysql`)**:
  ```bash
  mysql -u root -e "SHOW REPLICA STATUS\G" | grep -E "Replica_IO_Running|Replica_SQL_Running|Last_Error"
  ```
  Pastikan `Replica_IO_Running: Yes` dan `Replica_SQL_Running: Yes`.
- **Kembali ke mode File JSON (darurat)**:
  Ubah `CAREER_OPS_STORAGE=file` di `/opt/career-ops/.env.mysql` lalu restart `ui-server.mjs`.
