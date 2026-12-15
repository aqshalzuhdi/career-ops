<h1 align="center">Career Asal.My.ID</h1>
<p align="center"><strong>Unofficial career-ops web experience</strong></p>

<p align="center">
  <a href="README.md">Bahasa Indonesia</a> |
  <a href="README.en.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.pt-BR.md"><strong>Português (Brasil)</strong></a> |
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

> **Aviso Não Oficial e Créditos:**
> Este projeto é uma distribuição web <strong>não oficial</strong> construída sobre o repositório open-source <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> criado por <a href="https://github.com/santifer"><strong>@santifer</strong></a> e colaboradores.

---

## Visão Geral e Recursos Principais

- **Multi-Usuário e RBAC Granular**: Autenticação por cookie de sessão (`cops_sid`), permissões padronizadas `<módulo>.<recurso>.<ação>` (`read`, `create`, `update`, `delete`, `run`, `scan`, `export`, `permission`, `execute`), gerenciamento em `/admin/roles` e auto-migração MySQL.
- **MySQL e Armazenamento Híbrido U3/S3**: Persistência centralizada em MySQL (`co_users`, `co_roles`, `co_permissions`, `co_api_tokens`, `co_traffic_logs`, `co_ai_usage`, `co_tailored_cv_jobs`) e sincronização S3/U3 por usuário para Alta Disponibilidade (HA).
- **AI & Usage + Provedores/Modelos Personalizados**: Suporte multi-provedor (Gemini, OpenRouter, OpenAI, Anthropic e OpenAI-compatible), chaves API isoladas por usuário e rastreamento acumulado de tokens.
- **Tailored CV Studio e Public API**: Geração de CV e carta de apresentação em PDF com mais de 30 templates HTML pela web ou `POST /api/v1/tailored-cv` (síncrono e assíncrono via `mysql-queue-worker.mjs` + webhook).
- **API Docs Interativo (`/api-docs`) e API Tokens (`/api-tokens`)**: Documentação OpenAPI 3.1.0 filtrada automaticamente pelas permissões RBAC do usuário.

---

## Pré-requisitos e Bibliotecas Necessárias

- **Node.js**: `^22.13.0` ou `>=23.4.0` e **npm** (`v10+`).
- **Banco de Dados**: **MySQL 8.0+** ou **MariaDB 10.6+** (obrigatório para multi-usuário, fila de jobs, RBAC e logs).
- **Playwright + Chromium**: Necessário para renderizar PDFs e Browser Apply (`npx playwright install chromium` e `sudo npx playwright install-deps chromium` no Linux).
- **Armazenamento S3 / Altare U3 (Opcional)**: Para sincronização multi-VPS via `@aws-sdk/client-s3`.
- **Chaves API de IA**: Pelo menos uma chave Gemini, OpenRouter, OpenAI, Anthropic ou endpoint compatível com OpenAI.

---

## Instalação e Deploy

### 1. Clonar e Instalar Dependências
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

### 3. Compilar a Aplicação Web (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Iniciar o Servidor Web e o Worker
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. Login Inicial e Configuração
Entre com a conta admin inicial (verifique os logs de inicialização ou `co_users`), altere a senha imediatamente, configure provedores em **Administrator > Master AI & Config**, gerencie cargos em **Role & RBAC** e adicione suas chaves em **API Keys**.

---

## Notas Importantes

- Em VPS com <= 2 GB de RAM, use sempre `NODE_OPTIONS="--max-old-space-size=1024"` durante o build.
- Use `flock` e `BUILD_DIST=".next-staging"` em scripts de auto-sync como `co-sync.sh` para evitar processos duplicados.
- As migrações de RBAC (`co_roles`, `co_permissions`, `co_api_tokens`) ocorrem automaticamente na primeira requisição após reiniciar.

---

## Créditos

Créditos totais ao repositório oficial upstream: [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) e colaboradores).
