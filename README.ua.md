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
  <a href="README.ua.md"><strong>Українська</strong></a> |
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

> **Неофіційне повідомлення та подяки:**
> Цей проєкт є <strong>неофіційним</strong> веб-дистрибутивом на основі open-source репозиторію <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a>, створеного <a href="https://github.com/santifer"><strong>@santifer</strong></a> та учасниками спільноти.

---

## Огляд та Основні Можливості

- **Багатокористувацький режим і гранулярний RBAC**: автентифікація через session cookie (`cops_sid`), стандартизовані права `<модуль>.<функція>.<дія>`, керування в `/admin/roles` та авто-міграція MySQL.
- **MySQL та гібридне сховище U3/S3**: централізоване зберігання в MySQL і синхронізація файлів користувачів через S3/U3 для високої доступності (HA).
- **AI & Usage + кастомні провайдери/моделі**: підтримка Gemini, OpenRouter, OpenAI, Anthropic та OpenAI-сумісних провайдерів, ізольовані API-ключі користувачів і облік токенів.
- **Tailored CV Studio та Public API**: генерація PDF-резюме й супровідних листів із 30+ HTML-шаблонів через веб або `POST /api/v1/tailored-cv` (`mysql-queue-worker.mjs` + webhook).
- **Інтерактивна API Docs (`/api-docs`) та API Tokens (`/api-tokens`)**: документація OpenAPI 3.1.0, автоматично відфільтрована за RBAC-правами користувача.

---

## Вимоги та Необхідні Бібліотеки

- **Node.js**: `^22.13.0` або `>=23.4.0`, **npm** (`v10+`).
- **База даних**: **MySQL 8.0+** або **MariaDB 10.6+**.
- **Playwright + Chromium**: для рендерингу PDF та Browser Apply (`npx playwright install chromium` та `sudo npx playwright install-deps chromium`).
- **S3 / Altare U3 (опціонально)**: для синхронізації між VPS через `@aws-sdk/client-s3`.
- **AI API-ключі**: щонайменше один ключ Gemini, OpenRouter, OpenAI, Anthropic або OpenAI-сумісний endpoint.

---

## Встановлення та Розгортання

### 1. Клонування та встановлення залежностей
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. Налаштування `.env`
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

### 3. Збірка веб-додатку (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Запуск веб-сервера та воркера черги
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. Перший вхід і налаштування
Увійдіть під початковим обліковим записом адміністратора (перевірте логи запуску або `co_users`), одразу змініть пароль, налаштуйте провайдерів у **Administrator > Master AI & Config**, ролі в **Role & RBAC** та ключі в **API Keys**.

---

## Важливі зауваження

- На VPS із <= 2 ГБ RAM під час збірки завжди використовуйте `NODE_OPTIONS="--max-old-space-size=1024"`.
- У скриптах автосинхронізації (`co-sync.sh`) використовуйте `flock` та `BUILD_DIST=".next-staging"`.
- Міграція RBAC (`co_roles`, `co_permissions`, `co_api_tokens`) виконується автоматично під час першого запиту після перезапуску.

---

## Подяки

Повна подяка офіційному upstream-репозиторію: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) та контриб'ютори).
