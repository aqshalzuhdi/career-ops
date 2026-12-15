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
  <a href="README.ta.md"><strong>தமிழ்</strong></a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.hi.md">हिन्दी</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **அதிகாரப்பூர்வமற்ற அறிவிப்பு & நன்றிகள்:**
> இந்தத் திட்டம் <a href="https://github.com/santifer"><strong>@santifer</strong></a> மற்றும் பங்களிப்பாளர்களால் உருவாக்கப்பட்ட <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> open-source களஞ்சியத்தின் அடிப்படையில் உருவாக்கப்பட்ட <strong>அதிகாரப்பூர்வமற்ற (Unofficial)</strong> வலைப் பதிப்பாகும்.

---

## கண்ணோட்டம் & முக்கிய அம்சங்கள்

- **பல-பயனர் & நுண்ணிய RBAC**: Session cookie அங்கீகாரம் (`cops_sid`), `<module>.<feature>.<action>` அனுமதிகள், `/admin/roles` மேலாண்மை மற்றும் MySQL தானியங்கி இடம்பெயர்வு.
- **MySQL & U3/S3 கலப்பின சேமிப்பகம்**: MySQL-ல் மைய சேமிப்பு மற்றும் High Availability (HA)-க்கான பயனர் கோப்பு ஒத்திசைவு.
- **AI & Usage + தனிப்பயன் Provider/Model**: Gemini, OpenRouter, OpenAI, Anthropic மற்றும் OpenAI-compatible ஆதரவு, தனிப்பட்ட API விசைகள் மற்றும் டோக்கன் கண்காணிப்பு.
- **Tailored CV Studio & Public API**: 30+ HTML டெம்ப்ளேட்களுடன் Web UI அல்லது `POST /api/v1/tailored-cv` (`mysql-queue-worker.mjs` + webhook) வழியாக PDF CV உருவாக்கம்.
- **API Docs (`/api-docs`) & API Tokens (`/api-tokens`)**: பயனர் RBAC அனுமதிகளுக்கு ஏற்ப வடிகட்டப்பட்ட OpenAPI 3.1.0 ஆவணங்கள்.

---

## தேவைகள் & நூலகங்கள்

- **Node.js**: `^22.13.0` அல்லது `>=23.4.0`, **npm** (`v10+`).
- **தரவுத்தளம்**: **MySQL 8.0+** அல்லது **MariaDB 10.6+**.
- **Playwright + Chromium**: PDF உருவாக்கத்திற்கும் Browser Apply-க்கும் (`npx playwright install chromium` மற்றும் `sudo npx playwright install-deps chromium`).
- **S3 / Altare U3 (விருப்பம்)**: `@aws-sdk/client-s3` மூலம் பல VPS ஒத்திசைவு.
- **AI API விசைகள்**: Gemini, OpenRouter, OpenAI, Anthropic ஆகியவற்றில் குறைந்தது ஒன்று.

---

## நிறுவல் & Deploy வழிகாட்டி

### 1. Clone & Dependencies நிறுவல்
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. `.env` அமைப்பு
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

### 3. Web Build (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Web Server & Queue Worker இயக்குதல்
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. முதல் உள்நுழைவு & அமைப்பு
ஆரம்ப admin கணக்கில் உள்நுழைந்து (startup logs அல்லது `co_users` பார்க்கவும்) உடனே கடவுச்சொல்லை மாற்றவும்; **Master AI & Config**, **Role & RBAC** மற்றும் **API Keys** ஆகியவற்றை அமைக்கவும்.

---

## முக்கிய குறிப்புகள்

- <= 2 GB RAM உள்ள VPS-ல் build செய்யும்போது `NODE_OPTIONS="--max-old-space-size=1024"` பயன்படுத்தவும்.
- `co-sync.sh` போன்ற auto-sync ஸ்கிரிப்ட்களில் `flock` மற்றும் `BUILD_DIST=".next-staging"` பயன்படுத்தவும்.
- மறுதொடக்கத்திற்குப் பிறகு முதல் கோரிக்கையில் RBAC இடம்பெயர்வு தானாக இயங்கும்.

---

## நன்றிகள்

அதிகாரப்பூர்வ upstream களஞ்சியத்திற்கு முழு நன்றிகள்: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer)).
