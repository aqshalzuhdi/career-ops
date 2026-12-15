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
  <a href="README.zh-TW.md"><strong>繁體中文</strong></a> |
  <a href="README.ua.md">Українська</a> |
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

> **非官方說明與致謝：**
> 本專案是基於 <a href="https://github.com/santifer"><strong>@santifer</strong></a> 與貢獻者建立的開源專案 <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> 所建構的<strong>非官方（Unofficial）</strong>Web 發行版。

---

## 專案簡介與核心功能

- **多使用者與細粒度 RBAC**：支援 Session Cookie 驗證（`cops_sid`）、標準化 `<模組>.<功能>.<操作>` 權限（`read`, `create`, `update`, `delete`, `run`, `scan`, `export`, `permission`, `execute`）、`/admin/roles` 管理與 MySQL 自動遷移。
- **MySQL 與混合 U3/S3 儲存**：集中儲存於 MySQL（`co_users`, `co_roles`, `co_permissions`, `co_api_tokens`, `co_traffic_logs`, `co_ai_usage`, `co_tailored_cv_jobs`），並支援 S3/U3 跨節點高可用（HA）同步。
- **AI & Usage + 自訂 Provider/模型**：支援 Gemini、OpenRouter、OpenAI、Anthropic 與 OpenAI 相容介面，獨立個人 API Key 與累計 Token 統計。
- **Tailored CV Studio 與公共 API**：內建 30+ HTML 範本，可透過 Web UI 或 `POST /api/v1/tailored-cv`（支援同步與 `mysql-queue-worker.mjs` 非同步 Webhook 回呼）產生客製化履歷與求職信 PDF。
- **互動式 API Docs (`/api-docs`) 與 API Tokens (`/api-tokens`)**：依據使用者 RBAC ACL 自動過濾 OpenAPI 3.1.0 文件與 Token 權限管理。

---

## 環境需求與必備套件

- **Node.js**：`^22.13.0` 或 `>=23.4.0`，**npm**（`v10+`）。
- **資料庫**：**MySQL 8.0+** 或 **MariaDB 10.6+**（多使用者、佇列 Worker、RBAC 與流量日誌必備）。
- **Playwright + Chromium**：用於 PDF 轉檔與瀏覽器自動填寫（Linux 需執行 `npx playwright install chromium` 及 `sudo npx playwright install-deps chromium`）。
- **S3 / Altare U3 物件儲存（選用）**：透過 `@aws-sdk/client-s3` 進行多節點檔案同步。
- **AI API Key**：至少設定 Gemini、OpenRouter、OpenAI、Anthropic 或自訂 OpenAI 相容端點之一。

---

## 安裝與部署指南

### 1. Clone 專案並安裝相依套件
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. 設定 `.env`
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

### 3. 建置 Web 應用 (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. 啟動 Web 伺服器與佇列 Worker
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. 初次登入與設定
使用系統建立的初始管理員帳號登入（請查看啟動日誌或 `co_users`），立即變更密碼，於 **Administrator > Master AI & Config** 設定 AI Provider，於 **Role & RBAC** 管理角色權限，並在 **API Keys** 填入個人金鑰。

---

## 重要注意事項

- 在 <= 2 GB RAM 的 VPS 建置時，請務必加上 `NODE_OPTIONS="--max-old-space-size=1024"`。
- 在 `co-sync.sh` 等自動同步腳本中使用 `flock` 與 `BUILD_DIST=".next-staging"` 以避免重複啟動程序。
- 重啟後的第一次請求會自動遷移 `co_roles`、`co_permissions` 與 `co_api_tokens`。

---

## 致謝

完整致謝歸屬於官方上游專案：[https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops)（[@santifer](https://github.com/santifer) 與全體貢獻者）。
