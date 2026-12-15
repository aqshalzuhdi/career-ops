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
  <a href="README.cn.md"><strong>简体中文</strong></a> |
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
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **非官方说明与致谢：**
> 本项目是基于 <a href="https://github.com/santifer"><strong>@santifer</strong></a> 及贡献者创建的开源项目 <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> 构建的<strong>非官方（Unofficial）</strong>Web 发行版。

---

## 项目简介与核心功能

- **多用户与细粒度 RBAC**：基于 Session Cookie（`cops_sid`）的认证，标准化的 `<模块>.<功能>.<操作>` 权限（`read`, `create`, `update`, `delete`, `run`, `scan`, `export`, `permission`, `execute`），支持 `/admin/roles` 管理与 MySQL 自动迁移。
- **MySQL 与混合 U3/S3 存储**：集中存储于 MySQL（`co_users`, `co_roles`, `co_permissions`, `co_api_tokens`, `co_traffic_logs`, `co_ai_usage`, `co_tailored_cv_jobs`），支持按用户同步至 S3/U3 实现高可用（HA）。
- **AI & Usage + 自定义 Provider/模型**：支持 Gemini、OpenRouter、OpenAI、Anthropic 及自定义 OpenAI 兼容接口，用户独立 API Key 与累计 Token 统计。
- **Tailored CV Studio 与公共 API**：内置 30+ HTML 模板，支持通过 Web 界面或 `POST /api/v1/tailored-cv`（支持同步与 `mysql-queue-worker.mjs` 异步回调）生成定制简历与求职信 PDF。
- **交互式 API Docs (`/api-docs`) 与 API Tokens (`/api-tokens`)**：根据用户 RBAC 权限自动过滤 OpenAPI 3.1.0 文档，支持多 Token 与细粒度 ACL 控制。

---

## 环境要求与依赖库

- **Node.js**：`^22.13.0` 或 `>=23.4.0`，**npm**（`v10+`）。
- **数据库**：**MySQL 8.0+** 或 **MariaDB 10.6+**（多用户、任务队列、RBAC 与流量日志必需）。
- **Playwright + Chromium**：用于 PDF 渲染与浏览器自动投递（Linux 需执行 `npx playwright install chromium` 和 `sudo npx playwright install-deps chromium`）。
- **S3 / Altare U3 对象存储（可选）**：通过 `@aws-sdk/client-s3` 实现多节点文件同步。
- **AI API Key**：至少配置 Gemini、OpenRouter、OpenAI、Anthropic 或自定义 OpenAI 兼容接口之一。

---

## 安装与部署指南

### 1. 克隆仓库并安装依赖
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. 配置 `.env`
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

### 3. 构建 Web 应用 (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. 启动 Web 服务与队列 Worker
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. 首次登录与初始化
使用初始化管理员账号登录（查看启动日志或 `co_users` 表），立即修改密码，在 **Administrator > Master AI & Config** 配置 AI 提供商，在 **Role & RBAC** 管理权限，并在 **API Keys** 中填写个人密钥。

---

## 注意事项

- 在 <= 2 GB 内存的 VPS 上构建时，务必设置 `NODE_OPTIONS="--max-old-space-size=1024"`。
- 在 `co-sync.sh` 等自动同步脚本中使用 `flock` 和 `BUILD_DIST=".next-staging"` 防止重复启动进程。
- 重启后的首次请求会自动完成 `co_roles`、`co_permissions`、`co_api_tokens` 的 RBAC 迁移。

---

## 致谢

完整版权与致谢归属官方上游仓库：[https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops)（[@santifer](https://github.com/santifer) 及全体贡献者）。
