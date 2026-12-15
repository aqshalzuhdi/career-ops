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

> **Unofficial Notice & Credits:**  
> This project is an **unofficial** web distribution built on top of the open-source **[career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops)** repository created by **[@santifer](https://github.com/santifer)** and contributors. Full credit for the core concepts, job evaluation pipeline, and foundational scripts belongs to [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops).

---

## Overview & Key Features

**Career Asal.My.ID** extends the `career-ops` web experience for multi-user VPS/server deployments with MySQL persistence, S3/U3 hybrid storage, granular RBAC, and public API integrations:

- **Multi-User Auth & Granular RBAC**: Session-cookie authentication (`cops_sid`) with standardized `<module>.<feature>.<action>` permissions (`read`, `create`, `update`, `delete`, `run`, `scan`, `export`, `permission`, `execute`), Role & Permission management in `/admin/roles`, and automatic MySQL schema/data migration.
- **MySQL & Hybrid U3/S3 Storage**: Centralized MySQL storage (`co_users`, `co_roles`, `co_permissions`, `co_api_tokens`, `co_traffic_logs`, `co_ai_usage`, `co_tailored_cv_jobs`) plus per-user workspace file sync to S3-compatible / Altare U3 for multi-node High Availability (HA).
- **AI & Usage + Custom Providers/Models**: Multi-provider AI support (Gemini, OpenRouter, OpenAI, Anthropic, and custom OpenAI-compatible providers), isolated per-user API keys, and cumulative AI token usage tracking.
- **Tailored CV Studio & Public API**: Automated CV & Cover Letter PDF generation from reference CVs (PDF/DOCX/Markdown) using 30+ HTML templates, available in the Web UI and via `POST /api/v1/tailored-cv` (sync and async via `mysql-queue-worker.mjs` + webhook callbacks).
- **Interactive API Docs (`/api-docs`) & API Tokens (`/api-tokens`)**: OpenAPI 3.1.0 documentation filtered dynamically by the user's RBAC ACLs, with multi-token management and granular token ACLs.
- **Pipeline, Follow-ups, Explore, Scheduled Scans, & Traffic Logs**: Application tracking, automated portal scan scheduling, per-user file manager, and server-side paginated traffic logs.

---

## Prerequisites & Required Libraries

Ensure your server or local environment meets these requirements before installation:

1. **Runtime & Package Manager**
   - **Node.js**: `^22.13.0` or `>=23.4.0`
   - **npm**: bundled with Node.js (`v10+`)
2. **Database**
   - **MySQL 8.0+** or **MariaDB 10.6+** (required for multi-user mode, Tailored CV queue, RBAC, and Traffic Logs).
3. **Browser Engine (Playwright + Chromium)**
   - Required for rendering CV & Cover Letter PDFs and Browser Apply.
   - On Linux VPS (Ubuntu/Debian), install Chromium OS dependencies via `npx playwright install-deps chromium`.
4. **Object Storage (Optional, for Multi-VPS / HA)**
   - S3-compatible object storage (e.g. Altare U3, MinIO, AWS S3, Cloudflare R2) via `@aws-sdk/client-s3`.
5. **AI Provider API Key**
   - At least one of: Google Gemini (`GEMINI_API_KEY`), OpenRouter (`OPENROUTER_API_KEY`), OpenAI (`OPENAI_API_KEY`), Anthropic (`ANTHROPIC_API_KEY`), or a custom OpenAI-compatible endpoint.
6. **OS Utilities (Linux VPS)**
   - `git`, `curl`, `util-linux` (`flock` to prevent concurrent build/sync runs).

### Core Libraries (`package.json` & `web/package.json`)
- **Frontend & Web Server**: `next` (16.x), `react` (19.x), `tailwindcss`, `lucide-react`
- **Database & Storage**: `mysql2`, `@aws-sdk/client-s3`
- **PDF, Documents & Parsing**: `playwright`, `pdf-parse`, `mammoth`, `js-yaml`, `marked`, `zod`

---

## Installation & Deployment Guide

### 1. Clone Repository & Install Dependencies
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops
npm install
cd web
npm install
npx playwright install chromium
```
On a fresh Ubuntu/Debian VPS:
```bash
sudo npx playwright install-deps chromium
```

### 2. Configure `.env`
Create `/opt/career-ops/.env`:
```env
CAREER_OPS_PORT=3090
CAREER_OPS_MULTI_USER=1

# MySQL Configuration (Required for Multi-User & Queue Worker)
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=career_ops
MYSQL_PASSWORD=your_strong_password
MYSQL_DATABASE=career_ops
MYSQL_SSL=false

# Optional: S3 / Altare U3 Storage for multi-node file sync
# U3_ENDPOINT=https://...
# U3_BUCKET=career-ops
# U3_ACCESS_KEY=...
# U3_SECRET_KEY=...
# U3_REGION=us-east-1

# Optional: Default AI API keys (users can also set their own keys in the UI)
# GEMINI_API_KEY=...
# OPENROUTER_API_KEY=...
```
> Ensure the MySQL user has `CREATE`, `ALTER`, `SELECT`, `INSERT`, `UPDATE`, `DELETE` privileges on the target database; all `co_*` tables are initialized and migrated automatically on startup.

### 3. Build the Web Application (`Next.js`)
On memory-constrained VPS instances (1-2 GB RAM), limit worker threads and heap memory during build:
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Start the Web Server & Queue Worker
Start the web server from the repository root (default port `3090`):
```bash
cd /opt/career-ops
node scripts/ui-server.mjs
```
For async queue processing (`POST /api/v1/tailored-cv` with `async: true` and scheduled jobs), run the worker in a separate process (e.g. `systemd` or `pm2`):
```bash
cd /opt/career-ops
node scripts/mysql-queue-worker.mjs
```
If using a reverse proxy (Nginx / Caddy / Cloudflare Tunnel), route traffic to `http://127.0.0.1:3090`.

### 5. Initial Login & Setup
1. Open the app in your browser (`http://localhost:3090` or your domain).
2. Sign in with the initial bootstrapped admin account (check startup logs or `co_users`, and **change the password immediately**).
3. Go to **Administrator > Master AI & Config** to configure global AI providers, active models, and user registration settings.
4. Go to **Administrator > Role & RBAC** to manage role permissions and custom ACLs.
5. Add personal AI API keys via the **API Keys** button in the bottom-left sidebar or on **AI & Usage**.
6. For external integrations (e.g. n8n), create tokens under **API & Integrasi > API & Token** and test endpoints in **API Docs**.

---

## Important Operational Notes

- **Low-RAM Build Guard**: Always pass `NODE_OPTIONS="--max-old-space-size=1024"` when building on <= 2 GB RAM VPS nodes to prevent OOM crashes.
- **Avoid Double Processes on Auto-Sync**: When using auto-sync scripts such as `co-sync.sh`, use `flock` and `BUILD_DIST=".next-staging"` so live traffic is never disrupted and duplicate `ui-server.mjs` instances are not spawned.
- **Automatic RBAC Migration**: Updates to the RBAC permission schema automatically migrate `co_roles`, `co_permissions`, and `co_api_tokens` on the first request after restart.
- **Token & Webhook Security**: Store `cops_tok_...` tokens securely (shown only once on creation/regeneration) and provide `callbackToken` when using `callbackUrl`.
- **Additional Docs**: See `docs/MYSQL_SETUP.md`, `docs/U3_SETUP.md`, `docs/WEB_UI.md`, and `docs/HA_PHASE3.md` for deeper infrastructure guides.

---

## Credits

Full credits to the official upstream repository and its contributors:
- **Upstream Repository**: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops)
- **Original Author**: [@santifer](https://github.com/santifer)
