# Panduan Setup MySQL Altare (Multi-VPS Sync)

Panduan ini menjelaskan cara memindahkan data sistem multi-user (`users`, `roles`, `sessions`, `master_config`, `api_tokens`, dan `traffic_logs`) dari file JSON ke **Managed MySQL Altare** agar VPS 1 dan VPS 2 terhubung ke satu database terpusat secara real-time tanpa setup replikasi manual.

## Prasyarat
- Sudah membuat database di menu **MySQL databases** pada dashboard Altare.
- Mencatat **Connection string** (`MYSQL_URL`) atau detail **Host**, **Port**, **Database**, **User**, dan **Password** dari Altare.

---

## Langkah 1: Konfigurasi `.env.mysql` di VPS 1 & VPS 2
Buat file `/opt/career-ops/.env.mysql` di **kedua VPS** (VPS 1 dan VPS 2) dengan isi yang sama:

```env
CAREER_OPS_STORAGE=mysql
MYSQL_URL=mysql://USER:PASSWORD@HOST:PORT/DATABASE?ssl-mode=REQUIRED
MYSQL_POOL_SIZE=5
```

Alternatif jika ingin menulis field terpisah:

```env
CAREER_OPS_STORAGE=mysql
MYSQL_HOST=HOST_DARI_ALTARE
MYSQL_PORT=31083
MYSQL_DATABASE=career
MYSQL_USER=career
MYSQL_PASSWORD=PASSWORD_DARI_ALTARE
MYSQL_SSL=REQUIRED
MYSQL_POOL_SIZE=5
```

> Catatan: `MYSQL_POOL_SIZE=5` per VPS menjaga total koneksi tetap aman di bawah batas 25 koneksi pada paket gratis Altare. Jika ingin memverifikasi sertifikat CA secara ketat, unduh file CA dari Altare lalu tambahkan `MYSQL_SSL_CA=/opt/career-ops/altare-ca.pem`.

---

## Langkah 2: Install Dependensi & Migrasi Data Awal (Cukup di VPS 1)
1. Tarik kode terbaru dan install dependensi `mysql2`:
   ```bash
   cd /opt/career-ops && git pull origin main && npm --prefix web install
   ```
2. Jalankan migrasi tabel dan impor data `.ui-*` yang sudah ada ke MySQL Altare (cukup dijalankan **sekali** dari VPS 1):
   ```bash
   cd /opt/career-ops && npm run mysql:migrate
   ```
3. Rebuild dan restart aplikasi di VPS 1:
   ```bash
   cd /opt/career-ops/web && rm -rf .next && RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
   ```
   ```bash
   pkill -9 -f "ui-server|next" || true && cd /opt/career-ops && NODE_OPTIONS="--max-old-space-size=512" UV_THREADPOOL_SIZE=2 nohup node ui-server.mjs >/tmp/co.log 2>&1 &
   ```

---

## Langkah 3: Aktifkan di VPS 2 (Failover)
1. Pastikan `.env.mysql` sudah dibuat di `/opt/career-ops/.env.mysql` pada VPS 2 dengan kredensial yang sama.
2. Tarik kode terbaru, install `mysql2`, lalu rebuild dan restart aplikasi (tidak perlu menjalankan `mysql:migrate` lagi karena tabel sudah terisi dari VPS 1):
   ```bash
   cd /opt/career-ops && git pull origin main && npm --prefix web install
   ```
   ```bash
   cd /opt/career-ops/web && rm -rf .next && RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
   ```

---

## Troubleshooting
- **Kembali ke mode File JSON (darurat)**: ubah `CAREER_OPS_STORAGE=file` di `/opt/career-ops/.env.mysql` lalu restart `ui-server.mjs`.
- **Cek koneksi dari VPS ke MySQL Altare**:
  ```bash
  nc -zv HOST_DARI_ALTARE PORT_DARI_ALTARE
  ```
