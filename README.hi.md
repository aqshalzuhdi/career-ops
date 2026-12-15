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
  <a href="README.ar.md">العربية</a> |
  <a href="README.hi.md"><strong>हिन्दी</strong></a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **अनौपचारिक सूचना और श्रेय:**
> यह प्रोजेक्ट <a href="https://github.com/santifer"><strong>@santifer</strong></a> और योगदानकर्ताओं द्वारा बनाए गए ओपन-सोर्स रिपॉज़िटरी <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> पर आधारित एक <strong>अनौपचारिक (Unofficial)</strong> वेब संस्करण है।

---

## मुख्य विशेषताएं

- **मल्टी-यूज़र और ग्रैन्युलर RBAC**: सेशन कुकी प्रमाणीकरण (`cops_sid`), मानकीकृत `<module>.<feature>.<action>` अनुमतियाँ, `/admin/roles` प्रबंधन और MySQL ऑटो-माइग्रेशन।
- **MySQL और हाइब्रिड U3/S3 स्टोरेज**: MySQL में केंद्रीकृत डेटा और High Availability (HA) के लिए S3/U3 फ़ाइल सिंक।
- **AI & Usage + कस्टम प्रोवाइडर/मॉडल**: Gemini, OpenRouter, OpenAI, Anthropic और OpenAI-compatible सपोर्ट, यूज़र-वार API कुंजियाँ और टोकन उपयोग ट्रैकिंग।
- **Tailored CV Studio और Public API**: 30+ HTML टेम्पलेट्स के साथ वेब UI या `POST /api/v1/tailored-cv` (`mysql-queue-worker.mjs` + webhook) से PDF CV निर्माण।
- **इंटरैक्टिव API Docs (`/api-docs`) और API Tokens (`/api-tokens`)**: यूज़र की RBAC अनुमतियों के अनुसार स्वचालित रूप से फ़िल्टर किए गए OpenAPI 3.1.0 दस्तावेज़।

---

## आवश्यकताएँ और लाइब्रेरी

- **Node.js**: `^22.13.0` या `>=23.4.0`, **npm** (`v10+`)।
- **डेटाबेस**: **MySQL 8.0+** या **MariaDB 10.6+**।
- **Playwright + Chromium**: PDF रेंडरिंग और Browser Apply के लिए (`npx playwright install chromium` और `sudo npx playwright install-deps chromium`)।
- **S3 / Altare U3 (वैकल्पिक)**: `@aws-sdk/client-s3` के माध्यम से मल्टी-VPS सिंक के लिए।
- **AI API कुंजी**: Gemini, OpenRouter, OpenAI, Anthropic में से कम से कम एक।

---

## इंस्टॉलेशन और डिप्लॉयमेंट गाइड

### 1. रिपॉज़िटरी क्लोन करें और पैकेज इंस्टॉल करें
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. `.env` कॉन्फ़िगर करें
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

### 3. वेब ऐप बिल्ड करें (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. वेब सर्वर और क्यू वर्कर चलाएं
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. प्रारंभिक लॉगिन और सेटअप
प्रारंभिक एडमिन खाते से लॉगिन करें (स्टार्टअप लॉग या `co_users` देखें), तुरंत पासवर्ड बदलें, और **Master AI & Config**, **Role & RBAC**, तथा **API Keys** सेट करें।

---

## महत्वपूर्ण निर्देश

- <= 2 GB RAM वाले VPS पर बिल्ड करते समय हमेशा `NODE_OPTIONS="--max-old-space-size=1024"` उपयोग करें।
- `co-sync.sh` जैसी ऑटो-सिंक स्क्रिप्ट में `flock` और `BUILD_DIST=".next-staging"` का उपयोग करें।
- रीस्टार्ट के बाद पहले अनुरोध पर RBAC माइग्रेशन (`co_roles`, `co_permissions`, `co_api_tokens`) स्वतः हो जाता है।

---

## श्रेय

आधिकारिक अपस्ट्रीम रिपॉज़िटरी को पूरा श्रेय: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer))।
