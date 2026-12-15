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
  <a href="README.hi.md">हिन्दी</a> |
  <a href="README.tr.md"><strong>Türkçe</strong></a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **Resmi Olmayan Sürüm Notu ve Teşekkür:**
> Bu proje, <a href="https://github.com/santifer"><strong>@santifer</strong></a> ve katkıda bulunanlar tarafından geliştirilen açık kaynaklı <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> deposu üzerine kurulu <strong>resmi olmayan (Unofficial)</strong> bir web dağıtımıdır.

---

## Genel Bakış ve Temel Özellikler

- **Çoklu Kullanıcı ve Ayrıntılı RBAC**: Oturum çerezi doğrulaması (`cops_sid`), standart `<modül>.<özellik>.<eylem>` izinleri, `/admin/roles` yönetimi ve otomatik MySQL geçişi.
- **MySQL ve Hibrit U3/S3 Depolama**: Merkezi MySQL veritabanı ve Yüksek Erişilebilirlik (HA) için kullanıcı bazlı S3/U3 dosya senkronizasyonu.
- **AI & Usage + Özel Sağlayıcı/Model**: Gemini, OpenRouter, OpenAI, Anthropic ve OpenAI uyumlu sağlayıcı desteği, kullanıcıya özel API anahtarları ve token kullanım takibi.
- **Tailored CV Studio ve Public API**: 30+ HTML şablonuyla Web arayüzünden veya `POST /api/v1/tailored-cv` (`mysql-queue-worker.mjs` + webhook) üzerinden PDF CV üretimi.
- **Etkileşimli API Docs (`/api-docs`) ve API Tokens (`/api-tokens`)**: Kullanıcının RBAC yetkilerine göre otomatik filtrelenen OpenAPI 3.1.0 dokümantasyonu.

---

## Gereksinimler ve Kütüphaneler

- **Node.js**: `^22.13.0` veya `>=23.4.0`, **npm** (`v10+`).
- **Veritabanı**: **MySQL 8.0+** veya **MariaDB 10.6+**.
- **Playwright + Chromium**: PDF oluşturma ve Browser Apply için (`npx playwright install chromium` ve Linux'ta `sudo npx playwright install-deps chromium`).
- **S3 / Altare U3 (Opsiyonel)**: `@aws-sdk/client-s3` ile çoklu VPS dosya senkronizasyonu için.
- **AI API Anahtarları**: Gemini, OpenRouter, OpenAI, Anthropic veya OpenAI uyumlu bir uç noktadan en az biri.

---

## Kurulum ve Dağıtım Rehberi

### 1. Depoyu Klonlayın ve Bağımlılıkları Kurun
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. `.env` Dosyasını Yapılandırın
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

### 3. Web Uygulamasını Derleyin (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Web Sunucusunu ve Kuyruk Worker'ını Başlatın
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. İlk Giriş ve Kurulum
Başlangıç yönetici hesabıyla giriş yapın (başlangıç günlüklerini veya `co_users` tablosunu kontrol edin), şifreyi hemen değiştirin, **Administrator > Master AI & Config**, **Role & RBAC** ve **API Keys** ayarlarını yapın.

---

## Önemli Notlar

- <= 2 GB RAM'li VPS'lerde derleme yaparken her zaman `NODE_OPTIONS="--max-old-space-size=1024"` kullanın.
- `co-sync.sh` gibi otomatik senkronizasyon betiklerinde çift işlem oluşmasını önlemek için `flock` ve `BUILD_DIST=".next-staging"` kullanın.
- RBAC geçişleri (`co_roles`, `co_permissions`, `co_api_tokens`) yeniden başlatma sonrası ilk istekte otomatik çalışır.

---

## Teşekkür

Tüm haklar ve teşekkürler resmi upstream deposuna aittir: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) ve katkıda bulunanlar).
