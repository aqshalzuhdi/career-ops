<h1 align="center">Career Asal.My.ID</h1>
<p align="center"><strong>Unofficial career-ops web experience</strong></p>

<p align="center">
  <a href="README.md">Bahasa Indonesia</a> |
  <a href="README.en.md">English</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.fr.md"><strong>Français</strong></a> |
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

> **Mention Non Officielle & Crédits :**
> Ce projet est une distribution web <strong>non officielle</strong> basée sur le dépôt open-source <a href="https://github.com/career-ops-hq/career-ops"><strong>career-ops-hq/career-ops</strong></a> créé par <a href="https://github.com/santifer"><strong>@santifer</strong></a> et ses contributeurs.

---

## Aperçu & Fonctionnalités Clés

- **Multi-Utilisateurs & RBAC Granulaire** : Authentification par cookie (`cops_sid`), permissions standardisées `<module>.<fonction>.<action>` (`read`, `create`, `update`, `delete`, `run`, `scan`, `export`, `permission`, `execute`), gestion dans `/admin/roles` et auto-migration MySQL.
- **MySQL & Stockage Hybride U3/S3** : Persistance MySQL (`co_users`, `co_roles`, `co_permissions`, `co_api_tokens`, `co_traffic_logs`, `co_ai_usage`, `co_tailored_cv_jobs`) et synchronisation S3/U3 par utilisateur pour la Haute Disponibilité (HA).
- **AI & Usage + Fournisseurs/Modèles Personnalisés** : Support multi-fournisseurs (Gemini, OpenRouter, OpenAI, Anthropic et OpenAI-compatible), clés API isolées par utilisateur et suivi cumulé des tokens.
- **Tailored CV Studio & Public API** : Génération PDF de CV et lettre de motivation avec plus de 30 modèles HTML via l'interface web ou `POST /api/v1/tailored-cv` (synchrone et asynchrone via `mysql-queue-worker.mjs` + webhook).
- **API Docs Interactif (`/api-docs`) & API Tokens (`/api-tokens`)** : Documentation OpenAPI 3.1.0 filtrée automatiquement selon les droits RBAC de l'utilisateur.

---

## Prérequis & Bibliothèques Requises

- **Node.js** : `^22.13.0` ou `>=23.4.0` et **npm** (`v10+`).
- **Base de données** : **MySQL 8.0+** ou **MariaDB 10.6+** (requis pour le mode multi-utilisateurs, la file d'attente, RBAC et les logs).
- **Playwright + Chromium** : Requis pour le rendu PDF et Browser Apply (`npx playwright install chromium` et `sudo npx playwright install-deps chromium` sous Linux).
- **Stockage S3 / Altare U3 (Optionnel)** : Pour la synchronisation multi-VPS via `@aws-sdk/client-s3`.
- **Clés API IA** : Au moins une clé Gemini, OpenRouter, OpenAI, Anthropic ou un endpoint compatible OpenAI.

---

## Installation & Déploiement

### 1. Cloner et Installer les Dépendances
```bash
git clone https://github.com/aqshalzuhdi/career-ops.git
cd career-ops && npm install
cd web && npm install && npx playwright install chromium
sudo npx playwright install-deps chromium
```

### 2. Configurer `.env`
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

### 3. Compiler l'Application Web (`Next.js`)
```bash
cd web
RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack
```

### 4. Démarrer le Serveur Web et le Worker
```bash
cd /opt/career-ops && node scripts/ui-server.mjs
cd /opt/career-ops && node scripts/mysql-queue-worker.mjs
```

### 5. Première Connexion & Configuration
Connectez-vous avec le compte administrateur initial (voir logs de démarrage ou `co_users`), changez immédiatement le mot de passe, configurez les fournisseurs dans **Administrator > Master AI & Config**, gérez les rôles dans **Role & RBAC** et ajoutez vos clés dans **API Keys**.

---

## Notes Importantes

- Sur un VPS <= 2 Go de RAM, utilisez toujours `NODE_OPTIONS="--max-old-space-size=1024"` lors du build.
- Utilisez `flock` et `BUILD_DIST=".next-staging"` dans les scripts d'auto-sync comme `co-sync.sh` pour éviter les doublons de processus.
- La migration RBAC (`co_roles`, `co_permissions`, `co_api_tokens`) s'exécute automatiquement à la première requête après redémarrage.

---

## Crédits

Crédits complets au dépôt officiel upstream : [https://github.com/career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) ([@santifer](https://github.com/santifer) et contributeurs).
