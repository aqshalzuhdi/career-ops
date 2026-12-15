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
  <a href="README.ru.md"><strong>Русский</strong></a> |
  <a href="README.pl.md">Polski</a> |
  <a href="README.da.md">Dansk</a> |
  <a href="README.nb.md">Norsk (bokmål)</a> |
  <a href="README.ta.md">தமிழ்</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.hi.md">हिन्दी</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **Неофициальная версия и благодарности:**
> Этот проект является <strong>неофициальным</strong> веб-дистрибутивом на базе open-source репозитория <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a>, созданного <a href="https://github.com/santifer"><strong>@santifer</strong></a> и участниками.

---

## Обзор и Основные Возможности

- **Мультипользовательский режим и гранулярный RBAC**: аутентификация по cookie (`cops_sid`), стандартизированные права `<модуль>.<функция>.<действие>`, управление в `/admin/roles` и авто-миграция MySQL.
- **MySQL и гибридное хранилище U3/S3**: централизованное хранение в MySQL и синхронизация файлов пользователей через S3/U3 для высокой доступности (HA).
- **AI & Usage + пользовательские провайдеры/модели**: поддержка Gemini, OpenRouter, OpenAI, Anthropic и OpenAI-совместимых API, изолированные ключи пользователей и учет токенов.
- **Tailored CV Studio и Public API**: генерация PDF-резюме и сопроводительных писем на базе 30+ HTML-шаблонов через веб или `POST /api/v1/tailored-cv` (`mysql-queue-worker.mjs` + webhook).
- **Интерактивная API Docs (`/api-docs`) и API Tokens (`/api-tokens`)**: документация OpenAPI 3.1.0, автоматически фильтруемая по RBAC-правам пользователя.

---

## Требования и Необходимые Библиотеки

- **Node.js**: `^22.13.0` или `>=23.4.0`, **npm** (`v10+`).
- **База данных**: **MySQL 8.0+** или **MariaDB 10.6+**.
- **Playwright + Chromium**: для генерации PDF и Browser Apply (`npx playwright install chromium` и `sudo npx playwright install-deps chromium`).
- **S3 / Altare U3 (опционально)**: для синхронизации между VPS через `@aws-sdk/client-s3`.
- **API-ключи ИИ**: минимум один ключ Gemini, OpenRouter, OpenAI, Anthropic или OpenAI-совместимый endpoint.

---

## Установка и Развертывание

### 1. Клонирование и установка зависимостей
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. Настройка `.env`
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

### 3. Сборка веб-приложения (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Запуск веб-сервера и воркера очереди
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. Первый вход и настройка
Войдите под начальной учетной записью администратора (см. логи запуска или `co_users`), сразу смените пароль, настройте провайдеры в **Administrator > Master AI & Config**, роли в **Role & RBAC** и ключи в **API Keys**.

---

## Важные замечания

- На VPS с <= 2 ГБ RAM при сборке всегда указывайте `NODE_OPTIONS="--max-old-space-size=1024"`.
- В скриптах автосинхронизации (`co-sync.sh`) используйте `flock` и `BUILD_DIST=".next-staging"`.
- Миграция RBAC (`co_roles`, `co_permissions`, `co_api_tokens`) выполняется автоматически при первом запросе после перезапуска.

---

## Благодарности

Все права и благодарности официальному upstream-репозиторию: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) и контрибьюторы).
