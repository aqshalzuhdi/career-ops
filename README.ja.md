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
  <a href="README.ja.md"><strong>日本語</strong></a> |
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
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **非公式版のお知らせ & クレジット:**
> 本プロジェクトは、<a href="https://github.com/santifer"><strong>@santifer</strong></a> とコントリビューターによるオープンソースリポジトリ <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> を基盤とした<strong>非公式（Unofficial）</strong>Webディストリビューションです。

---

## 概要と主な機能

- **マルチユーザー & 細粒度RBAC**: セッションCookie認証（`cops_sid`）、標準化された `<module>.<feature>.<action>` 権限（`read`, `create`, `update`, `delete`, `run`, `scan`, `export`, `permission`, `execute`）、`/admin/roles` 管理、MySQL自動マイグレーション。
- **MySQL & ハイブリッドU3/S3ストレージ**: MySQL集約保存（`co_users`, `co_roles`, `co_permissions`, `co_api_tokens`, `co_traffic_logs`, `co_ai_usage`, `co_tailored_cv_jobs`）およびHA向けユーザー別S3/U3同期。
- **AI & Usage + カスタムプロバイダー/モデル**: Gemini、OpenRouter、OpenAI、Anthropic、OpenAI互換プロバイダー対応、ユーザー別のAPIキー管理、トークン使用量の累積記録。
- **Tailored CV Studio & Public API**: 30種類以上のHTMLテンプレートを用いてWeb UIまたは `POST /api/v1/tailored-cv`（`mysql-queue-worker.mjs` + Webhook対応）から履歴書・カバーレターPDFを生成。
- **対話型 API Docs (`/api-docs`) & API Tokens (`/api-tokens`)**: ユーザーのRBAC ACLに応じて自動フィルタリングされるOpenAPI 3.1.0ドキュメントとトークン権限管理。

---

## 前提条件と必要なライブラリ

- **Node.js**: `^22.13.0` または `>=23.4.0`、**npm** (`v10+`)。
- **データベース**: **MySQL 8.0+** または **MariaDB 10.6+**（マルチユーザー、キューワーカー、RBAC、トラフィックログに必須）。
- **Playwright + Chromium**: PDF生成およびBrowser Applyに必須（Linuxでは `npx playwright install chromium` と `sudo npx playwright install-deps chromium`）。
- **S3 / Altare U3 ストレージ（任意）**: `@aws-sdk/client-s3` によるマルチVPSファイル同期用。
- **AI APIキー**: Gemini、OpenRouter、OpenAI、Anthropic、またはOpenAI互換エンドポイントのいずれか1つ以上。

---

## インストール・デプロイ手順

### 1. リポジトリのクローンと依存関係のインストール
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. `.env` の設定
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

### 3. Webアプリのビルド (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Webサーバーとキューワーカーの起動
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. 初回ログインと初期設定
初期管理者アカウントでログイン後（起動ログまたは `co_users` を確認）、直ちにパスワードを変更し、**Administrator > Master AI & Config** でプロバイダー設定、**Role & RBAC** で権限管理、**API Keys** で個人キーを設定してください。

---

## 運用上の注意点

- RAM 2GB以下のVPSではビルド時に必ず `NODE_OPTIONS="--max-old-space-size=1024"` を指定してください。
- `co-sync.sh` などの自動同期スクリプトでは、二重起動を防ぐため `flock` と `BUILD_DIST=".next-staging"` を使用してください。
- 再起動後の最初のリクエスト時に `co_roles`、`co_permissions`、`co_api_tokens` が自動マイグレーションされます。

---

## クレジット

公式アップストリームリポジトリに深く感謝します: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) およびコントリビューターの皆様)。
