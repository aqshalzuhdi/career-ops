<h1 align="center">Career Asal.My.ID</h1>
<p align="center"><strong>Unofficial career-ops web experience</strong></p>

<p align="center">
  <a href="README.md">Bahasa Indonesia</a> |
  <a href="README.en.md">English</a> |
  <a href="README.es.md"><strong>Español</strong></a> |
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
  <a href="README.vi.md">Tiếng Việt</a>
</p>

> **Aviso No Oficial y Créditos:**
> Este proyecto es una distribución web <strong>no oficial</strong> basada en el repositorio open-source <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> creado por <a href="https://github.com/santifer"><strong>@santifer</strong></a> y sus colaboradores.

---

## Resumen y Características Principales

- **Multi-Usuario y RBAC Granular**: Autenticación por cookie de sesión (`cops_sid`), permisos estandarizados `<módulo>.<función>.<acción>` (`read`, `create`, `update`, `delete`, `run`, `scan`, `export`, `permission`, `execute`), gestión en `/admin/roles` y auto-migración MySQL.
- **MySQL y Almacenamiento Híbrido U3/S3**: Persistencia centralizada en MySQL (`co_users`, `co_roles`, `co_permissions`, `co_api_tokens`, `co_traffic_logs`, `co_ai_usage`, `co_tailored_cv_jobs`) y sincronización S3/U3 por usuario para Alta Disponibilidad (HA).
- **AI & Usage + Proveedores/Modelos Personalizados**: Soporte multi-proveedor (Gemini, OpenRouter, OpenAI, Anthropic y OpenAI-compatible), claves API aisladas por usuario y registro acumulado de tokens.
- **Tailored CV Studio y Public API**: Generación de CV y carta de presentación en PDF con más de 30 plantillas HTML desde la web o `POST /api/v1/tailored-cv` (síncrono y asíncrono con `mysql-queue-worker.mjs` + webhook).
- **API Docs Interactivo (`/api-docs`) y API Tokens (`/api-tokens`)**: Especificación OpenAPI 3.1.0 filtrada automáticamente según los permisos RBAC del usuario.

---

## Requisitos Previos y Librerías

- **Node.js**: `^22.13.0` o `>=23.4.0` y **npm** (`v10+`).
- **Base de Datos**: **MySQL 8.0+** o **MariaDB 10.6+** (obligatorio para modo multi-usuario, cola de trabajos, RBAC y logs).
- **Playwright + Chromium**: Necesario para generar PDFs y Browser Apply (`npx playwright install chromium` y `sudo npx playwright install-deps chromium` en Linux).
- **Almacenamiento S3 / Altare U3 (Opcional)**: Para sincronización multi-VPS mediante `@aws-sdk/client-s3`.
- **Claves API de IA**: Al menos una de Gemini, OpenRouter, OpenAI, Anthropic o un proveedor OpenAI-compatible.

---

## Guía de Instalación y Despliegue

### 1. Clonar e Instalar Dependencias
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. Configurar `.env`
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

### 3. Compilar la Web (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Iniciar el Servidor Web y el Worker
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. Primer Inicio de Sesión y Configuración
Inicia sesión con el usuario administrador inicial (revisa los logs de arranque o `co_users`), cambia la contraseña de inmediato, configura proveedores en **Administrator > Master AI & Config**, gestiona roles en **Role & RBAC** y añade claves API en **API Keys**.

---

## Notas Importantes

- En VPS con <= 2 GB de RAM, usa siempre `NODE_OPTIONS="--max-old-space-size=1024"` al compilar.
- Usa `flock` y `BUILD_DIST=".next-staging"` en scripts de auto-sync como `co-sync.sh` para evitar procesos duplicados.
- Las migraciones de esquema RBAC (`co_roles`, `co_permissions`, `co_api_tokens`) se ejecutan automáticamente en la primera petición tras reiniciar.

---

## Créditos

Créditos completos al repositorio oficial upstream: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) y colaboradores).
