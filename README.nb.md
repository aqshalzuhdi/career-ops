<h1 align="center">Career Asal.My.ID</h1>
<p align="center"><strong>Unofficial career-ops web experience</strong></p>

<p align="center">
  <a href="README.md">Bahasa Indonesia</a> |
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
  <a href="README.nb.md"><strong>Norsk (bokmål)</strong></a> |
  <a href="README.ta.md">தமிழ்</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.hi.md">हिन्दी</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **Uoffisiell Merknad & Credits:**
> Dette prosjektet er en <strong>uoffisiell</strong> web-distribusjon bygget på open-source-repoet <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> av <a href="https://github.com/santifer"><strong>@santifer</strong></a> og bidragsytere.

---

## Oversikt & Hovedfunksjoner

- **Flerbruker & Granulær RBAC**: Session-cookie-autentisering (`cops_sid`), standardiserte `<modul>.<funksjon>.<handling>` rettigheter, administrasjon i `/admin/roles` og automatisk MySQL-migrering.
- **MySQL & Hybrid U3/S3-lagring**: Sentral MySQL-lagring samt S3/U3-filsynkronisering per bruker for High Availability (HA).
- **AI & Usage + Egendefinerte Tilbydere/Modeller**: Støtte for Gemini, OpenRouter, OpenAI, Anthropic og OpenAI-kompatible endepunkter med isolerte API-nøkler og tokensporing.
- **Tailored CV Studio & Public API**: PDF-generering av CV og søknadsbrev med 30+ HTML-maler via web eller `POST /api/v1/tailored-cv` (`mysql-queue-worker.mjs` + webhook).
- **Interaktiv API Docs (`/api-docs`) & API Tokens (`/api-tokens`)**: OpenAPI 3.1.0 filtrert automatisk etter brukerens RBAC-tilganger.

---

## Forutsetninger & Nødvendige Biblioteker

- **Node.js**: `^22.13.0` eller `>=23.4.0`, **npm** (`v10+`).
- **Database**: **MySQL 8.0+** eller **MariaDB 10.6+**.
- **Playwright + Chromium**: For PDF-rendering og Browser Apply (`npx playwright install chromium` og `sudo npx playwright install-deps chromium`).
- **S3 / Altare U3 (Valgfritt)**: For multi-VPS-synkronisering via `@aws-sdk/client-s3`.
- **AI API-nøkler**: Minst én av Gemini, OpenRouter, OpenAI, Anthropic eller OpenAI-kompatibel tilbyder.

---

## Installasjon & Deployment

### 1. Klon repo & installer avhengigheter
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. Konfigurer `.env`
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

### 3. Bygg web-appen (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Start webserver & queue-worker
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. Første innlogging & oppsett
Logg inn med den opprinnelige admin-kontoen (sjekk oppstartslogger eller `co_users`), endre passordet umiddelbart, konfigurer tilbydere under **Administrator > Master AI & Config**, roller under **Role & RBAC** og personlige nøkler under **API Keys**.

---

## Viktige Driftsnotater

- Bruk alltid `NODE_OPTIONS="--max-old-space-size=1024"` ved bygging på VPS med <= 2 GB RAM.
- Bruk `flock` og `BUILD_DIST=".next-staging"` i auto-sync-skript som `co-sync.sh`.
- RBAC-migreringer (`co_roles`, `co_permissions`, `co_api_tokens`) kjører automatisk ved første forespørsel etter omstart.

---

## Credits

Full anerkjennelse til det offisielle upstream-repoet: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) og bidragsytere).
