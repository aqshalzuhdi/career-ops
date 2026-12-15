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
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.vi.md"><strong>Tiếng Việt</strong></a>
</p>

> **Thông báo Không chính thức & Ghi nhận:**
> Dự án này là bản phân phối web <strong>không chính thức (Unofficial)</strong> được xây dựng trên nền tảng mã nguồn mở <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> của <a href="https://github.com/santifer"><strong>@santifer</strong></a> và cộng đồng.

---

## Tổng quan & Tính năng Chính

- **Đa người dùng & RBAC chi tiết**: Xác thực bằng cookie phiên (`cops_sid`), chuẩn quyền `<module>.<feature>.<action>`, quản lý tại `/admin/roles` và tự động migrate MySQL.
- **MySQL & Lưu trữ lai U3/S3**: Lưu trữ tập trung trên MySQL và đồng bộ file người dùng qua S3/U3 cho High Availability (HA).
- **AI & Usage + Nhà cung cấp/Model tùy chỉnh**: Hỗ trợ Gemini, OpenRouter, OpenAI, Anthropic và OpenAI-compatible, khóa API riêng từng người dùng và thống kê token tích lũy.
- **Tailored CV Studio & Public API**: Tạo PDF CV và thư xin việc từ 30+ mẫu HTML qua Web UI hoặc `POST /api/v1/tailored-cv` (`mysql-queue-worker.mjs` + webhook).
- **API Docs tương tác (`/api-docs`) & API Tokens (`/api-tokens`)**: Tài liệu OpenAPI 3.1.0 tự động lọc theo quyền RBAC của người dùng.

---

## Yêu cầu Hệ thống & Thư viện

- **Node.js**: `^22.13.0` hoặc `>=23.4.0`, **npm** (`v10+`).
- **Cơ sở dữ liệu**: **MySQL 8.0+** hoặc **MariaDB 10.6+**.
- **Playwright + Chromium**: Dùng để xuất PDF và Browser Apply (`npx playwright install chromium` và `sudo npx playwright install-deps chromium` trên Linux).
- **S3 / Altare U3 (Tùy chọn)**: Đồng bộ đa VPS qua `@aws-sdk/client-s3`.
- **AI API Key**: Ít nhất một trong Gemini, OpenRouter, OpenAI, Anthropic hoặc endpoint tương thích OpenAI.

---

## Hướng dẫn Cài đặt & Triển khai

### 1. Clone repo & Cài đặt thư viện
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. Cấu hình `.env`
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

### 3. Build ứng dụng Web (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Khởi chạy Web Server & Queue Worker
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. Đăng nhập lần đầu & Thiết lập
Đăng nhập bằng tài khoản admin mặc định (xem log khởi động hoặc bảng `co_users`), đổi mật khẩu ngay lập tức, cấu hình AI tại **Administrator > Master AI & Config**, phân quyền tại **Role & RBAC** và nhập khóa cá nhân tại **API Keys**.

---

## Lưu ý Quan trọng

- Trên VPS RAM <= 2 GB, luôn dùng `NODE_OPTIONS="--max-old-space-size=1024"` khi build.
- Dùng `flock` và `BUILD_DIST=".next-staging"` trong script auto-sync như `co-sync.sh` để tránh chạy trùng tiến trình.
- Migration RBAC (`co_roles`, `co_permissions`, `co_api_tokens`) tự động chạy ở request đầu tiên sau khi khởi động lại.

---

## Ghi nhận

Toàn bộ ghi nhận thuộc về kho mã nguồn chính thức: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) và cộng đồng).
