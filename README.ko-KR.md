<h1 align="center">Career Asal.My.ID</h1>
<p align="center"><strong>Unofficial career-ops web experience</strong></p>

<p align="center">
  <a href="README.md">Bahasa Indonesia</a> |
  <a href="README.en.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.pt-BR.md">Português (Brasil)</a> |
  <a href="README.ko-KR.md"><strong>한국어</strong></a> |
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
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **비공식 안내 및 크레딧:**
> 이 프로젝트는 <a href="https://github.com/santifer"><strong>@santifer</strong></a>와 기여자들이 만든 오픈소스 저장소 <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a>를 기반으로 구축된 <strong>비공식(Unofficial)</strong> 웹 배포판입니다.

---

## 개요 및 주요 기능

- **멀티 유저 & 세분화된 RBAC**: 세션 쿠키 인증(`cops_sid`), 표준화된 `<모듈>.<기능>.<동작>` 권한(`read`, `create`, `update`, `delete`, `run`, `scan`, `export`, `permission`, `execute`), `/admin/roles` 관리 및 MySQL 자동 마이그레이션.
- **MySQL & 하이브리드 U3/S3 스토리지**: MySQL 중앙 저장소(`co_users`, `co_roles`, `co_permissions`, `co_api_tokens`, `co_traffic_logs`, `co_ai_usage`, `co_tailored_cv_jobs`) 및 고가용성(HA)을 위한 사용자별 S3/U3 동기화.
- **AI & Usage + 커스텀 프로바이더/모델**: Gemini, OpenRouter, OpenAI, Anthropic 및 OpenAI 호환 커스텀 프로바이더 지원, 사용자별 독립 API 키 및 누적 토큰 사용량 추적.
- **Tailored CV Studio & Public API**: 30개 이상의 HTML 템플릿으로 웹 또는 `POST /api/v1/tailored-cv`(`mysql-queue-worker.mjs` + 웹훅 콜백 지원)를 통해 맞춤형 이력서/커버레터 PDF 생성.
- **대화형 API Docs (`/api-docs`) & API Tokens (`/api-tokens`)**: 사용자 RBAC ACL에 따라 자동 필터링되는 OpenAPI 3.1.0 문서 및 세분화된 토큰 권한 관리.

---

## 사전 요구 사항 및 필수 라이브러리

- **Node.js**: `^22.13.0` 또는 `>=23.4.0`, **npm** (`v10+`).
- **데이터베이스**: **MySQL 8.0+** 또는 **MariaDB 10.6+** (멀티 유저, 큐 워커, RBAC 및 트래픽 로그에 필수).
- **Playwright + Chromium**: PDF 렌더링 및 Browser Apply에 필요 (Linux에서 `npx playwright install chromium` 및 `sudo npx playwright install-deps chromium`).
- **S3 / Altare U3 스토리지 (선택)**: `@aws-sdk/client-s3`를 통한 다중 VPS 파일 동기화용.
- **AI API 키**: Gemini, OpenRouter, OpenAI, Anthropic 또는 OpenAI 호환 엔드포인트 중 최소 하나 이상.

---

## 설치 및 배포 가이드

### 1. 저장소 클론 및 의존성 설치
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. `.env` 설정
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

### 3. 웹 애플리케이션 빌드 (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. 웹 서버 및 큐 워커 실행
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. 초기 로그인 및 설정
초기 관리자 계정으로 로그인한 뒤(시작 로그 또는 `co_users` 확인) 즉시 비밀번호를 변경하고, **Administrator > Master AI & Config**에서 프로바이더를 설정하며, **Role & RBAC**에서 권한을 관리하고 **API Keys**에 개인 키를 등록하세요.

---

## 운영 시 주의사항

- RAM 2GB 이하 VPS에서는 빌드 시 반드시 `NODE_OPTIONS="--max-old-space-size=1024"`를 지정하세요.
- `co-sync.sh` 같은 자동 동기화 스크립트에서는 중복 프로세스를 막기 위해 `flock`과 `BUILD_DIST=".next-staging"`을 사용하세요.
- 재시작 후 첫 요청 시 `co_roles`, `co_permissions`, `co_api_tokens`가 자동으로 마이그레이션됩니다.

---

## 크레딧

공식 업스트림 저장소에 모든 크레딧이 있습니다: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) 및 기여자들).
