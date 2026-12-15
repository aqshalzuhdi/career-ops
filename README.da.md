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
  <a href="README.da.md"><strong>Dansk</strong></a> |
  <a href="README.nb.md">Norsk (bokmål)</a> |
  <a href="README.ta.md">தமிழ்</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.hi.md">हिन्दी</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **Uofficiel Bemærkning & Credits:**
> Dette projekt er en <strong>uofficiel</strong> web-distribution bygget oven på open-source-repoet <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> af <a href="https://github.com/santifer"><strong>@santifer</strong></a> og bidragydere.

---

## Oversigt & Nøglefunktioner

- **Multi-Bruger & Granulær RBAC**: Session-cookie auth (`cops_sid`), standardiserede `<modul>.<funktion>.<handling>` rettigheder, styring i `/admin/roles` og automatisk MySQL-migrering.
- **MySQL & Hybrid U3/S3-lagring**: Central MySQL-lagring samt S3/U3-filsynkronisering pr. bruger til High Availability (HA).
- **AI & Usage + Brugerdefinerede Udbydere/Modeller**: Understøttelse af Gemini, OpenRouter, OpenAI, Anthropic og OpenAI-kompatible endpoints med isolerede API-nøgler og token-sporing.
- **Tailored CV Studio & Public API**: PDF-generering af CV og ansøgning med 30+ HTML-skabeloner via web eller `POST /api/v1/tailored-cv` (`mysql-queue-worker.mjs` + webhook).
- **Interaktiv API Docs (`/api-docs`) & API Tokens (`/api-tokens`)**: OpenAPI 3.1.0 filtreret automatisk efter brugerens RBAC-rettigheder.

---

## Forudsætninger & Nødvendige Biblioteker

- **Node.js**: `^22.13.0` eller `>=23.4.0`, **npm** (`v10+`).
- **Database**: **MySQL 8.0+** eller **MariaDB 10.6+**.
- **Playwright + Chromium**: Til PDF-rendering og Browser Apply (`npx playwright install chromium` og `sudo npx playwright install-deps chromium`).
- **S3 / Altare U3 (Valgfri)**: Til multi-VPS-synkronisering via `@aws-sdk/client-s3`.
- **AI API-nøgler**: Mindst én af Gemini, OpenRouter, OpenAI, Anthropic eller OpenAI-kompatibel udbyder.

---

## Installation & Deployment

### 1. Klon repo & installer afhængigheder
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

### 3. Byg web-appen (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Start webserver & queue-worker
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. Første login & opsætning
Log ind med den initiale admin-konto (tjek opstartslogs eller `co_users`), skift adgangskode med det samme, opsæt udbydere under **Administrator > Master AI & Config**, roller under **Role & RBAC** og personlige nøgler under **API Keys**.

---

## Vigtige Driftsnoter

- Brug altid `NODE_OPTIONS="--max-old-space-size=1024"` ved build på VPS med <= 2 GB RAM.
- Brug `flock` og `BUILD_DIST=".next-staging"` i auto-sync-scripts som `co-sync.sh`.
- RBAC-migreringer (`co_roles`, `co_permissions`, `co_api_tokens`) kører automatisk ved første forespørgsel efter genstart.

---

## Credits

Fuld credit til det officielle upstream-repo: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) og bidragydere).
