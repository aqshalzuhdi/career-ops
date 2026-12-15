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
  <a href="README.nb.md">Norsk (bokmål)</a> |
  <a href="README.ta.md">தமிழ்</a> |
  <a href="README.ar.md"><strong>العربية</strong></a> |
  <a href="README.hi.md">हिन्दी</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **إشعار غير رسمي وحقوق الملكية:**
> هذا المشروع هو توزيعة ويب <strong>غير رسمية (Unofficial)</strong> مبنية على المستودع مفتوح المصدر <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> الذي أنشأه <a href="https://github.com/santifer"><strong>@santifer</strong></a> والمساهمون.

---

## نظرة عامة والميزات الرئيسية

- **تعدد المستخدمين ونظام RBAC دقيق**: مصادقة عبر جلسات الكوكيز (`cops_sid`)، صلاحيات قياسية بصيغة `<module>.<feature>.<action>`، إدارة الأدوار في `/admin/roles` وترحيل تلقائي لقاعدة MySQL.
- **MySQL وتخزين هجين U3/S3**: حفظ مركزي في MySQL ومزامنة ملفات المستخدمين عبر S3/U3 لضمان التوافر العالي (HA).
- **AI & Usage + مزودين ونماذج مخصصة**: دعم Gemini وOpenRouter وOpenAI وAnthropic ومزودي OpenAI-compatible مع مفاتيح API معزولة لكل مستخدم وتتبع الاستهلاك.
- **Tailored CV Studio وPublic API**: إنشاء السيرة الذاتية وخطاب التغطية بصيغة PDF عبر أكثر من 30 قالب HTML من الواجهة أو `POST /api/v1/tailored-cv` (`mysql-queue-worker.mjs` + webhook).
- **وثائق API التفاعلية (`/api-docs`) وإدارة التوكنات (`/api-tokens`)**: توثيق OpenAPI 3.1.0 مفلتر تلقائياً حسب صلاحيات RBAC للمستخدم.

---

## المتطلبات والمكتبات اللازمة

- **Node.js**: `^22.13.0` أو `>=23.4.0`، و**npm** (`v10+`).
- **قاعدة البيانات**: **MySQL 8.0+** أو **MariaDB 10.6+**.
- **Playwright + Chromium**: لتوليد ملفات PDF وBrowser Apply (`npx playwright install chromium` و`sudo npx playwright install-deps chromium`).
- **تخزين S3 / Altare U3 (اختياري)**: للمزامنة بين الخوادم عبر `@aws-sdk/client-s3`.
- **مفاتيح AI API**: مفتاح واحد على الأقل من Gemini أو OpenRouter أو OpenAI أو Anthropic.

---

## دليل التثبيت والنشر

### 1. استنساخ المستودع وتثبيت الاعتماديات
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. إعداد ملف `.env`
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

### 3. بناء تطبيق الويب (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. تشغيل خادم الويب وWorker الطابور
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. تسجيل الدخول الأول والإعداد
سجل الدخول بحساب المدير الافتراضي (راجع سجلات التشغيل أو `co_users`) وغيّر كلمة المرور فوراً، ثم اضبط المزودين في **Administrator > Master AI & Config** والأدوار في **Role & RBAC** والمفاتيح في **API Keys**.

---

## ملاحظات تشغيلية هامة

- في خوادم VPS بذاكرة <= 2 جيجابايت، استخدم دائماً `NODE_OPTIONS="--max-old-space-size=1024"` أثناء البناء.
- استخدم `flock` و`BUILD_DIST=".next-staging"` في سكربتات المزامنة مثل `co-sync.sh` لمنع تكرار العمليات.
- تتم هجرة صلاحيات RBAC (`co_roles`, `co_permissions`, `co_api_tokens`) تلقائياً عند أول طلب بعد إعادة التشغيل.

---

## حقوق الملكية

كامل الحقوق والتقدير للمستودع الرسمي: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) والمساهمون).
