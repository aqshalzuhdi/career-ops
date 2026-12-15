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
  <a href="README.pl.md"><strong>Polski</strong></a> |
  <a href="README.da.md">Dansk</a> |
  <a href="README.nb.md">Norsk (bokmål)</a> |
  <a href="README.ta.md">தமிழ்</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.hi.md">हिन्दी</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **Informacja Nieoficjalna i Podziękowania:**
> Ten projekt to <strong>nieoficjalna</strong> dystrybucja webowa oparta na repozytorium open-source <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> autorstwa <a href="https://github.com/santifer"><strong>@santifer</strong></a> i współtwórców.

---

## Przegląd i Główne Funkcje

- **Multi-User i Granularny RBAC**: Uwierzytelnianie cookie (`cops_sid`), ustandaryzowane uprawnienia `<moduł>.<funkcja>.<akcja>`, zarządzanie w `/admin/roles` i automatyczna migracja MySQL.
- **MySQL i Hybrydowe Storage U3/S3**: Centralna baza MySQL oraz synchronizacja plików użytkowników S3/U3 dla High Availability (HA).
- **AI & Usage + Własne Providery/Modele**: Wsparcie Gemini, OpenRouter, OpenAI, Anthropic i OpenAI-compatible, izolowane klucze API i zliczanie tokenów.
- **Tailored CV Studio i Public API**: Generowanie CV i listów motywacyjnych PDF z ponad 30 szablonów HTML przez UI lub `POST /api/v1/tailored-cv` (`mysql-queue-worker.mjs` + webhook).
- **Interaktywne API Docs (`/api-docs`) i API Tokens (`/api-tokens`)**: Dokumentacja OpenAPI 3.1.0 filtrowana automatycznie według uprawnień RBAC.

---

## Wymagania i Niezbędne Biblioteki

- **Node.js**: `^22.13.0` lub `>=23.4.0`, **npm** (`v10+`).
- **Baza danych**: **MySQL 8.0+** lub **MariaDB 10.6+**.
- **Playwright + Chromium**: Do renderowania PDF i Browser Apply (`npx playwright install chromium` oraz `sudo npx playwright install-deps chromium`).
- **S3 / Altare U3 (Opcjonalnie)**: Do synchronizacji między VPS przez `@aws-sdk/client-s3`.
- **Klucze API AI**: Minimum jeden z Gemini, OpenRouter, OpenAI, Anthropic lub własny endpoint OpenAI-compatible.

---

## Instalacja i Wdrożenie

### 1. Klonowanie i instalacja zależności
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. Konfiguracja `.env`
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

### 3. Budowanie aplikacji (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Uruchomienie serwera i workera kolejki
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. Pierwsze logowanie i konfiguracja
Zaloguj się na początkowe konto administratora (sprawdź logi startowe lub `co_users`), zmień hasło, skonfiguruj providery w **Administrator > Master AI & Config**, role w **Role & RBAC** oraz klucze w **API Keys**.

---

## Ważne Uwagi

- Na VPS z <= 2 GB RAM podczas budowania zawsze używaj `NODE_OPTIONS="--max-old-space-size=1024"`.
- W skryptach auto-sync (`co-sync.sh`) używaj `flock` oraz `BUILD_DIST=".next-staging"`.
- Migracja RBAC (`co_roles`, `co_permissions`, `co_api_tokens`) uruchamia się automatycznie przy pierwszym żądaniu po restarcie.

---

## Podziękowania

Pełne podziękowania dla oficjalnego repozytorium upstream: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) i współtwórcy).
