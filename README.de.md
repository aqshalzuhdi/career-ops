<h1 align="center">Career Asal.My.ID</h1>
<p align="center"><strong>Unofficial career-ops web experience</strong></p>

<p align="center">
  <a href="README.md">Bahasa Indonesia</a> |
  <a href="README.en.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md"><strong>Deutsch</strong></a> |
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

> **Inoffizieller Hinweis & Credits:**
> Dieses Projekt ist eine <strong>inoffizielle</strong> Web-Distribution auf Basis des Open-Source-Repositorys <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> von <a href="https://github.com/santifer"><strong>@santifer</strong></a> und Mitwirkenden.

---

## Überblick & Hauptfunktionen

- **Multi-User & Granulares RBAC**: Session-Cookie-Auth (`cops_sid`), standardisierte `<modul>.<feature>.<aktion>`-Berechtigungen (`read`, `create`, `update`, `delete`, `run`, `scan`, `export`, `permission`, `execute`), Verwaltung unter `/admin/roles` und automatische MySQL-Migration.
- **MySQL & Hybrider U3/S3-Speicher**: Zentrale Speicherung in MySQL (`co_users`, `co_roles`, `co_permissions`, `co_api_tokens`, `co_traffic_logs`, `co_ai_usage`, `co_tailored_cv_jobs`) sowie S3/U3-Sync pro Benutzer für High Availability (HA).
- **AI & Usage + Eigene Provider/Modelle**: Unterstützung für Gemini, OpenRouter, OpenAI, Anthropic und OpenAI-kompatible Provider, isolierte API-Keys pro Benutzer und kumulatives Token-Tracking.
- **Tailored CV Studio & Public API**: PDF-Erstellung für Lebenslauf und Anschreiben mit über 30 HTML-Vorlagen über Web-UI oder `POST /api/v1/tailored-cv` (synchron & asynchron via `mysql-queue-worker.mjs` + Webhook).
- **Interaktive API Docs (`/api-docs`) & API Tokens (`/api-tokens`)**: OpenAPI-3.1.0-Dokumentation, automatisch nach RBAC-ACLs gefiltert.

---

## Voraussetzungen & Benötigte Bibliotheken

- **Node.js**: `^22.13.0` oder `>=23.4.0` und **npm** (`v10+`).
- **Datenbank**: **MySQL 8.0+** oder **MariaDB 10.6+** (erforderlich für Multi-User, Queue-Worker, RBAC und Traffic-Logs).
- **Playwright + Chromium**: Für PDF-Rendering und Browser Apply (`npx playwright install chromium` sowie `sudo npx playwright install-deps chromium` unter Linux).
- **S3 / Altare U3 Storage (Optional)**: Für Multi-VPS-Dateisynchronisation via `@aws-sdk/client-s3`.
- **KI-API-Keys**: Mindestens ein Key für Gemini, OpenRouter, OpenAI, Anthropic oder einen OpenAI-kompatiblen Endpoint.

---

## Installation & Deployment

### 1. Repository klonen & Abhängigkeiten installieren
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. `.env` konfigurieren
```env
CAREER_OPS_PORT=3090
CAREER_OPS_MULTI_USER=1
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=career_ops
MYSQL_PASSWORD=your_strong_password
MYSQL_DATABASE=career_ops
MYSQL_SSL=false
```

### 3. Web-App bauen (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Web-Server & Queue-Worker starten
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. Erster Login & Einrichtung
Mit dem initialen Admin-Konto anmelden (Start-Logs oder `co_users` prüfen), Passwort sofort ändern, Provider unter **Administrator > Master AI & Config** einrichten, Rollen unter **Role & RBAC** pflegen und persönliche Keys unter **API Keys** hinterlegen.

---

## Wichtige Hinweise

- Auf VPS mit <= 2 GB RAM beim Build immer `NODE_OPTIONS="--max-old-space-size=1024"` setzen.
- Bei Auto-Sync-Skripten (`co-sync.sh`) `flock` und `BUILD_DIST=".next-staging"` verwenden, um doppelte Prozesse zu vermeiden.
- RBAC-Migrationen (`co_roles`, `co_permissions`, `co_api_tokens`) laufen beim ersten Request nach dem Neustart automatisch.

---

## Credits

Vollständige Credits an das offizielle Upstream-Repository: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) und Mitwirkende).
