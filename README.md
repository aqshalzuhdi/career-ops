<h1 align="center">Career Asal.My.ID</h1>
<p align="center"><strong>Unofficial career-ops web experience</strong></p>

<p align="center">
  <a href="README.md"><strong>Bahasa Indonesia</strong></a> |
  <a href="README.en.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <a href="README.ko-KR.md">한국어</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.cn.md">简体中文</a> |
  <a href="README.zh-TW.md">繁體中文</a> |
  <a href="README.ua.md">Українська</a> |
  <a href="README.ru.md">Русский</a> |
  <a href="README.pl.md">Polski</a> |
  <a href="README.da.md">Dansk</a> |
  <a href="README.nb.md">Norsk (bokmål)</a> |
  <a href="README.ta.md">தமிழ்</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.hi.md">हिन्दी</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **Catatan Unofficial & Credits:**  
> Proyek ini adalah versi pengembangan web **unofficial** (bukan rilis resmi) yang dibangun di atas proyek open-source **[career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops)** oleh **[@santifer](https://github.com/santifer)** dan para kontributor. Seluruh kredit konsep dasar, pipeline evaluasi lamaran, dan skrip inti tetap menjadi milik repository upstream [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops).

---

## Ringkasan Fitur

**Career Asal.My.ID** memperluas pengalaman web `career-ops` untuk kebutuhan deployment server / VPS multi-user dengan dukungan database MySQL, object storage S3/U3, manajemen RBAC granular, serta API publik:

- **Multi-User & Granular RBAC**: Autentikasi berbasis cookie sesi (`cops_sid`) dengan standar permission `<modul>.<fitur>.<aksi>` (`read`, `create`, `update`, `delete`, `run`, `scan`, `export`, `permission`, `execute`), manajemen Role & Permission di `/admin/roles`, serta auto-migrasi skema MySQL.
- **Database MySQL & Hybrid U3/S3 Storage**: Penyimpanan terpusat di MySQL (`co_users`, `co_roles`, `co_permissions`, `co_api_tokens`, `co_traffic_logs`, `co_ai_usage`, `co_tailored_cv_jobs`) dan sinkronisasi file workspace per-user ke S3-compatible / Altare U3 untuk High Availability (HA) antar VPS.
- **AI & Usage + Custom Provider/Model**: Dukungan multi-provider (Gemini, OpenRouter, OpenAI, Anthropic, serta custom OpenAI-compatible provider), per-user API keys terisolasi, dan pencatatan pemakaian token AI akumulatif.
- **Tailored CV Studio & Public API**: Pembuatan CV PDF & Cover Letter otomatis dari CV referensi (PDF/DOCX/Markdown) menggunakan 30+ template HTML, tersedia baik di Web UI maupun endpoint `POST /api/v1/tailored-cv` (sinkron & asinkron via `mysql-queue-worker.mjs` + webhook callback).
- **Interactive API Docs (`/api-docs`) & API Tokens (`/api-tokens`)**: Dokumentasi OpenAPI 3.1.0 yang terfilter otomatis sesuai hak akses RBAC user, lengkap dengan pengelolaan multi-token dan ACL granular.
- **Pipeline, Follow-ups, Explore, Scheduled Scans, & Traffic Logs**: Pelacakan lamaran, jadwal scan portal otomatis, file manager per-user, serta audit trafik server-side dengan filter & pagination.
- **Prompt & AI Pipeline Studio (`/prompts` & `/admin/prompts`)**: Manajemen 25 template prompt & 8 pipeline preset (Guardrails, TOON, H47 Token Optimizer, Zod Retry, Anti-Halusinasi, serta Humanizer + Natural Burstiness), fitur **Duplicate & Edit** custom template pribadi, **Bandingkan Preset (A vs B)** dengan *text marking*, dan telemetri penghematan token. Lihat panduan lengkapnya di [docs/PROMPT_PIPELINE_GUIDE.md](docs/PROMPT_PIPELINE_GUIDE.md).

---

## Prerequisites & Library yang Dibutuhkan

Pastikan lingkungan server/lokal memenuhi kebutuhan berikut sebelum instalasi:

1. **Runtime & Package Manager**
   - **Node.js**: `^22.13.0` atau `>=23.4.0`
   - **npm**: bawaan Node.js (`v10+`)
2. **Database**
   - **MySQL 8.0+** atau **MariaDB 10.6+** (wajib untuk mode multi-user, antrean Tailored CV, RBAC, dan Traffic Logs).
3. **Browser Engine (Playwright + Chromium)**
   - Digunakan untuk merender CV & Cover Letter menjadi PDF serta fitur Browser Apply.
   - Pada VPS Linux (Ubuntu/Debian), library sistem Chromium wajib dipasang melalui `npx playwright install-deps chromium`.
4. **Object Storage (Opsional, untuk Multi-VPS / HA)**
   - S3-compatible storage (mis. Altare U3, MinIO, AWS S3, Cloudflare R2) melalui `@aws-sdk/client-s3`.
5. **AI Provider API Key**
   - Minimal salah satu dari: Google Gemini (`GEMINI_API_KEY`), OpenRouter (`OPENROUTER_API_KEY`), OpenAI (`OPENAI_API_KEY`), Anthropic (`ANTHROPIC_API_KEY`), atau endpoint OpenAI-compatible custom.
6. **Utilitas OS (Linux VPS)**
   - `git`, `curl`, `util-linux` (`flock` untuk mencegah proses build/sync ganda).

### Library Utama (`package.json` & `web/package.json`)
- **Frontend & Web Server**: `next` (16.x), `react` (19.x), `tailwindcss`, `lucide-react`
- **Database & Storage**: `mysql2`, `@aws-sdk/client-s3`
- **PDF, Dokumen & Parsing**: `playwright`, `pdf-parse`, `mammoth`, `js-yaml`, `marked`, `zod`

---

## Cara Instalasi & Deploy Hingga Siap Dipakai

### 1. Clone Repository & Install Dependencies
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops
npm install
cd web
npm install
npx playwright install chromium
```
Jika dijalankan di VPS Linux (Ubuntu/Debian) yang baru:
```bash
sudo npx playwright install-deps chromium
```

### 2. Konfigurasi File `.env`
Buat atau salin `.env` di root proyek (`/opt/career-ops/.env`):
```env
CAREER_OPS_PORT=3090
CAREER_OPS_MULTI_USER=1

# Konfigurasi MySQL (Wajib untuk Multi-User & Queue Worker)
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=career_ops
MYSQL_PASSWORD=password_kuat_anda
MYSQL_DATABASE=career_ops
MYSQL_SSL=false

# Opsional: S3 / Altare U3 Storage untuk sync file antar node
# U3_ENDPOINT=https://...
# U3_BUCKET=career-ops
# U3_ACCESS_KEY=...
# U3_SECRET_KEY=...
# U3_REGION=us-east-1

# Opsional: API Key AI default (user juga bisa mengisi API key masing-masing di UI)
# GEMINI_API_KEY=...
# OPENROUTER_API_KEY=...
```
> Pastikan user database MySQL memiliki hak akses `CREATE`, `ALTER`, `SELECT`, `INSERT`, `UPDATE`, `DELETE` pada database target karena skema tabel (`co_*`) dibuat dan dimigrasi otomatis saat aplikasi pertama kali berjalan.

### 3. Build Aplikasi Web (`Next.js`)
Untuk VPS dengan RAM terbatas (mis. 1-2 GB), gunakan pembatasan thread dan memori agar proses build tidak OOM (*Out of Memory*):
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Menjalankan Server Web & Queue Worker
Jalankan web server di root proyek (port default `3090`):
```bash
cd /opt/career-ops
node scripts/ui-server.mjs
```
Untuk menjalankan antrean asinkron (`POST /api/v1/tailored-cv` dengan `async: true` dan scheduled jobs), jalankan worker di proses terpisah (mis. via `systemd` atau `pm2`):
```bash
cd /opt/career-ops
node scripts/mysql-queue-worker.mjs
```
Jika memakai reverse proxy (Nginx / Caddy / Cloudflare Tunnel), arahkan traffic domain Anda ke `http://127.0.0.1:3090`.

### 5. Login Awal & Konfigurasi Pertama
1. Buka aplikasi di browser (`http://localhost:3090` atau domain Anda).
2. Login menggunakan akun admin awal yang otomatis dibuat saat bootstrap (periksa log startup atau `.ui-users.json` / tabel `co_users`, lalu **segera ganti password**).
3. Masuk ke menu **Administrator > Master AI & Config** untuk mengatur provider AI, model aktif, dan registrasi user.
4. Masuk ke menu **Administrator > Role & RBAC** untuk mengatur hak akses tiap role dan mengelola permission.
5. Isi API Key AI pribadi melalui tombol **API Keys** di sidebar kiri bawah atau di halaman **AI & Usage**.
6. Jika ingin mengintegrasikan n8n / webhook eksternal, buat token di **API & Integrasi > API & Token** dan cek dokumentasi interaktifnya di **API Docs**.

---

## Hal-Hal yang Perlu Diperhatikan

- **Batas Memori Build di VPS**: Jangan jalankan `npx next build` tanpa `NODE_OPTIONS="--max-old-space-size=1024"` pada VPS ber-RAM <= 2 GB karena kompilasi webpack/TypeScript bisa kehabisan memori.
- **Mencegah Double Process saat Auto-Sync**: Jika memakai skrip sinkronisasi otomatis seperti `co-sync.sh`, gunakan `flock` dan `BUILD_DIST=".next-staging"` agar build baru tidak merusak `.next` yang sedang melayani request dan tidak memunculkan dua proses `ui-server.mjs`.
- **Migrasi Otomatis RBAC**: Setiap update versi yang mengubah struktur role/permission akan melakukan auto-migrasi pada `co_roles`, `co_permissions`, dan `co_api_tokens` secara otomatis pada request pertama setelah server restart.
- **Keamanan API Token & Webhook**: Simpan token `cops_tok_...` secara aman (hanya tampil satu kali saat dibuat/di-regenerate) dan selalu gunakan `callbackToken` saat memakai webhook `callbackUrl`.
- **Panduan Tambahan**: Lihat dokumentasi teknis detail di folder `docs/` ([Panduan Prompt & AI Pipeline](docs/PROMPT_PIPELINE_GUIDE.md), `docs/MYSQL_SETUP.md`, `docs/U3_SETUP.md`, `docs/WEB_UI.md`, `docs/HA_PHASE3.md`).

---

## Credits

Terima kasih kepada seluruh pembuat dan kontributor proyek resmi:
- **Upstream Repository**: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops)
- **Original Author**: [@santifer](https://github.com/santifer)
