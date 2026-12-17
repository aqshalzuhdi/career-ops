import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");
const requireFromWeb = createRequire(path.join(rootDir, "web", "package.json"));

function loadEnvMysql() {
  const envFile = path.join(rootDir, ".env.mysql");
  if (!fs.existsSync(envFile)) return;
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
    if (k && !(k in process.env)) {
      process.env[k] = v;
    }
  }
}

function buildConnOptions() {
  const rawUrl = (process.env.MYSQL_URL || process.env.CAREER_OPS_MYSQL_URL || "").trim();
  let host = process.env.MYSQL_HOST || "127.0.0.1";
  let port = Number(process.env.MYSQL_PORT || "3306");
  let user = process.env.MYSQL_USER || "career_ops";
  let password = process.env.MYSQL_PASSWORD || "";
  let database = process.env.MYSQL_DATABASE || "career_ops";
  let sslMode = (process.env.MYSQL_SSL || "").trim().toUpperCase();

  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.hostname) host = parsed.hostname;
      if (parsed.port) port = Number(parsed.port);
      if (parsed.username) user = decodeURIComponent(parsed.username);
      if (parsed.password) password = decodeURIComponent(parsed.password);
      const dbPath = parsed.pathname.replace(/^\/+/, "");
      if (dbPath) database = dbPath;
      const qSsl = (parsed.searchParams.get("ssl-mode") || parsed.searchParams.get("sslMode") || "").trim().toUpperCase();
      if (qSsl) sslMode = qSsl;
    } catch {
    }
  }

  const opts = { host, port, user, password, database };
  const caPath = (process.env.MYSQL_SSL_CA || "").trim();
  if (caPath && fs.existsSync(caPath)) {
    opts.ssl = { ca: fs.readFileSync(caPath, "utf8"), rejectUnauthorized: true };
  } else if (sslMode === "REQUIRED" || sslMode === "TRUE" || sslMode === "1") {
    opts.ssl = { rejectUnauthorized: false };
  } else if (sslMode === "VERIFY_CA" || sslMode === "VERIFY_IDENTITY") {
    opts.ssl = { rejectUnauthorized: true };
  }
  return opts;
}


const TEXT_EXTS = new Set([".md", ".txt", ".json", ".yml", ".yaml", ".tsv", ".csv", ".html"]);
const SKIP_FILES = new Set([".env", "ai-providers.json", "ai-models.json", "cv.md"]);
const SKIP_DIRS = ["documents/", "output/", "reports/", "jds/", "writing-samples/"];

function walkUserText(dir, baseDir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      walkUserText(full, baseDir, out);
    } else if (e.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, "/");
      const lower = rel.toLowerCase();
      if (SKIP_DIRS.some((d) => lower.startsWith(d))) continue;
      const base = path.posix.basename(lower);
      if (SKIP_FILES.has(base) || base.startsWith("resume") || base.startsWith("cv-") || base.startsWith("cv_")) continue;
      if (!TEXT_EXTS.has(path.posix.extname(base))) continue;
      const st = fs.statSync(full);
      if (st.size <= 512 * 1024) out.push({ rel, full, mtimeMs: Math.floor(st.mtimeMs) });
    }
  }
  return out;
}

function readJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

const DESTRUCTIVE_FLAGS = ["--fresh", "--reset", "--drop", "--wipe", "--truncate"];

async function main() {
  const args = new Set(process.argv.slice(2));
  const usedDestructive = DESTRUCTIVE_FLAGS.filter((flag) => args.has(flag));
  if (usedDestructive.length > 0) {
    console.error(
      `DITOLAK: Flag destruktif terdeteksi (${usedDestructive.join(", ")}). ` +
        `Script migrasi ini tidak mengizinkan penghapusan/reset tabel secara otomatis.`,
    );
    process.exit(1);
  }
  const forceRun = args.has("--force");

  loadEnvMysql();
  const mysql = requireFromWeb("mysql2/promise");
  const conn = await mysql.createConnection(buildConnOptions());

  const schemaSql = fs.readFileSync(path.join(rootDir, "scripts", "mysql-schema.sql"), "utf8");
  for (const stmt of schemaSql.split(/;\s*\r?\n/)) {
    const clean = stmt.trim();
    if (clean) await conn.query(clean);
  }

  if (!forceRun) {
    const [metaRows] = await conn.query(
      "SELECT meta_value FROM co_meta WHERE meta_key = 'initial_mysql_migration_done' LIMIT 1",
    );
    const doneVal = Array.isArray(metaRows) && metaRows[0] ? String(metaRows[0].meta_value || "") : "";
    if (doneVal === "1") {
      await conn.end();
      console.error(
        "DITOLAK: Migrasi awal MySQL sudah pernah selesai (initial_mysql_migration_done = 1). " +
          "Menjalankan ulang berisiko menimpa co_roles, co_users, co_sessions, dan co_api_tokens. " +
          "Gunakan --force hanya jika kamu yakin ingin menimpa data dari file lokal.",
      );
      process.exit(1);
    }

    const [[userCntRow]] = await conn.query("SELECT COUNT(*) AS cnt FROM co_users");
    const [[roleCntRow]] = await conn.query("SELECT COUNT(*) AS cnt FROM co_roles");
    const existingUsers = Number(userCntRow?.cnt || 0);
    const existingRoles = Number(roleCntRow?.cnt || 0);
    if (existingUsers > 0 || existingRoles > 0) {
      await conn.end();
      console.error(
        `DITOLAK: Database sudah berisi data (${existingUsers} users, ${existingRoles} roles). ` +
          `Untuk mencegah rollback co_roles/ACL dan sesi aktif, migrasi dihentikan. ` +
          `Gunakan --force hanya jika kamu yakin ingin menimpa data dari file lokal.`,
      );
      process.exit(1);
    }
  }

  const usersData = readJson(path.join(rootDir, ".ui-users.json"));
  let userCount = 0;
  if (Array.isArray(usersData?.users)) {
    for (const u of usersData.users) {
      if (!u?.username) continue;
      await conn.execute(
        `INSERT INTO co_users (username, display_name, role, active, salt, password_hash, created_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           display_name = VALUES(display_name),
           role = VALUES(role),
           active = VALUES(active),
           salt = VALUES(salt),
           password_hash = VALUES(password_hash),
           last_login_at = VALUES(last_login_at)`,
        [
          String(u.username).toLowerCase(),
          u.displayName || u.username,
          u.role || "operator",
          u.active === false ? 0 : 1,
          u.salt || "",
          u.passwordHash || "",
          u.createdAt || null,
          u.lastLoginAt || null,
        ],
      );
      userCount++;
    }
  }

  const rolesData = readJson(path.join(rootDir, ".ui-roles.json"));
  let roleCount = 0;
  if (Array.isArray(rolesData?.roles)) {
    for (const r of rolesData.roles) {
      if (!r?.id) continue;
      await conn.execute(
        `INSERT INTO co_roles (id, name, description, is_system, permissions)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           name = VALUES(name),
           description = VALUES(description),
           is_system = VALUES(is_system),
           permissions = VALUES(permissions)`,
        [
          r.id,
          r.name || r.id,
          r.description || "",
          r.isSystem ? 1 : 0,
          JSON.stringify(Array.isArray(r.permissions) ? r.permissions : []),
        ],
      );
      roleCount++;
    }
  }
  if (Array.isArray(rolesData?.customPermissions)) {
    await conn.execute(
      `INSERT INTO co_meta (meta_key, meta_value) VALUES ('custom_permissions', ?)
       ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)`,
      [JSON.stringify(rolesData.customPermissions)],
    );
  }

  const masterCfg = readJson(path.join(rootDir, ".ui-master-config.json"));
  if (masterCfg) {
    await conn.execute(
      `INSERT INTO co_meta (meta_key, meta_value) VALUES ('master_config', ?)
       ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)`,
      [JSON.stringify(masterCfg)],
    );
  }

  const sessionsData = readJson(path.join(rootDir, ".ui-sessions.json"));
  let sessionCount = 0;
  if (sessionsData && typeof sessionsData === "object") {
    for (const [sid, s] of Object.entries(sessionsData)) {
      if (!s?.username) continue;
      await conn.execute(
        `INSERT INTO co_sessions (sid, username, created_at) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE username = VALUES(username), created_at = VALUES(created_at)`,
        [sid, String(s.username).toLowerCase(), Number(s.createdAt) || Date.now()],
      );
      sessionCount++;
    }
  }

  const tokensData = readJson(path.join(rootDir, ".ui-api-tokens.json"));
  let tokenCount = 0;
  if (Array.isArray(tokensData?.tokens)) {
    for (const t of tokensData.tokens) {
      if (!t?.id || !t?.tokenHash) continue;
      await conn.execute(
        `INSERT INTO co_api_tokens (id, name, username, token_hash, prefix, acls, expires_at, active, created_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           name = VALUES(name),
           acls = VALUES(acls),
           expires_at = VALUES(expires_at),
           active = VALUES(active),
           last_used_at = VALUES(last_used_at)`,
        [
          t.id,
          t.name || "API Token",
          String(t.username || "").toLowerCase(),
          t.tokenHash,
          t.prefix || "cops_tok_",
          JSON.stringify(Array.isArray(t.acls) ? t.acls : []),
          t.expiresAt || null,
          t.active === false ? 0 : 1,
          t.createdAt || new Date().toISOString(),
          t.lastUsedAt || null,
        ],
      );
      tokenCount++;
    }
  }

  const logPath = path.join(rootDir, ".ui-traffic.log");
  let logCount = 0;
  if (fs.existsSync(logPath)) {
    const [existingRows] = await conn.query("SELECT COUNT(*) AS cnt FROM co_traffic_logs");
    const existingCount = Number(existingRows?.[0]?.cnt || 0);
    if (existingCount === 0) {
      const lines = fs.readFileSync(logPath, "utf8").trim().split(/\r?\n/).filter(Boolean).slice(-2500);
      for (const line of lines) {
        try {
          const entry = JSON.parse(line);
          await conn.execute(
            `INSERT INTO co_traffic_logs (ts, username, ip, category, method, path, status, detail, duration_ms, user_agent, auth_type, token_id, token_name)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              entry.ts || new Date().toISOString(),
              entry.username || "anonymous",
              entry.ip || "-",
              entry.category || "API",
              entry.method || "GET",
              String(entry.path || "/").slice(0, 300),
              Number(entry.status) || 200,
              String(entry.detail || "").slice(0, 300),
              typeof entry.durationMs === "number" ? entry.durationMs : null,
              entry.userAgent ? String(entry.userAgent).slice(0, 160) : null,
              entry.authType || null,
              entry.tokenId || null,
              entry.tokenName || null,
            ],
          );
          logCount++;
        } catch {
        }
      }
    }
  }

  const rootEnvFile = path.join(rootDir, ".env");
  let rootEnvCount = 0;
  if (fs.existsSync(rootEnvFile)) {
    for (const line of fs.readFileSync(rootEnvFile, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      let v = trimmed.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (!/^[A-Z0-9_]+$/.test(k) || !v) continue;
      if (/^(CAREER_OPS_|MYSQL_|PORT$|HOST$|NODE_|UV_|RAYON_|PLAYWRIGHT_)/.test(k)) continue;
      await conn.execute(
        "INSERT IGNORE INTO co_user_env (username, env_key, env_value) VALUES ('admin', ?, ?)",
        [k, v],
      );
      rootEnvCount++;
    }
  }

  const usersRoot = path.join(rootDir, "users");
  let userEnvCount = 0;
  let userAiCount = 0;
  let textFileCount = 0;
  if (fs.existsSync(usersRoot)) {
    for (const entry of fs.readdirSync(usersRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const uname = entry.name.toLowerCase();
      const uDir = path.join(usersRoot, entry.name);
      const envFile = path.join(uDir, ".env");
      if (fs.existsSync(envFile)) {
        for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith("#")) continue;
          const eq = trimmed.indexOf("=");
          if (eq === -1) continue;
          const k = trimmed.slice(0, eq).trim();
          let v = trimmed.slice(eq + 1).trim();
          if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
          if (!/^[A-Z0-9_]+$/.test(k)) continue;
          await conn.execute(
            "INSERT INTO co_user_env (username, env_key, env_value) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE env_value = VALUES(env_value)",
            [uname, k, v],
          );
          userEnvCount++;
        }
      }
      const provs = readJson(path.join(uDir, "ai-providers.json"));
      const mods = readJson(path.join(uDir, "ai-models.json"));
      for (const tf of walkUserText(uDir, uDir)) {
        const content = fs.readFileSync(tf.full, "utf8");
        await conn.execute(
          "INSERT INTO co_user_text_files (username, rel_path, content, updated_at_ms) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE content = IF(VALUES(updated_at_ms) > updated_at_ms, VALUES(content), content), updated_at_ms = GREATEST(updated_at_ms, VALUES(updated_at_ms))",
          [uname, tf.rel, content, tf.mtimeMs],
        );
        textFileCount++;
      }
      if (Array.isArray(provs) || Array.isArray(mods)) {
        await conn.execute(
          "INSERT INTO co_user_ai_config (username, providers, models) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE providers = VALUES(providers), models = VALUES(models)",
          [uname, JSON.stringify(Array.isArray(provs) ? provs : []), JSON.stringify(Array.isArray(mods) ? mods : [])],
        );
        userAiCount++;
      }
    }
  }

  await conn.execute(
    "INSERT INTO co_meta (meta_key, meta_value) VALUES ('initial_mysql_migration_done', '1') ON DUPLICATE KEY UPDATE meta_value = '1'",
  );
  await conn.execute(
    "INSERT INTO co_meta (meta_key, meta_value) VALUES ('initial_mysql_migration_at', ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
    [new Date().toISOString()],
  );
  await conn.end();
  console.log(
    `Migrasi MySQL selesai: ${userCount} users, ${roleCount} roles, ${sessionCount} sessions, ${tokenCount} tokens, ${logCount} logs, ${userEnvCount} user env keys (+${rootEnvCount} root .env keys for admin), ${userAiCount} user AI configs, ${textFileCount} text files.`,
  );
}

main().catch((err) => {
  console.error("Migrasi MySQL gagal:", err);
  process.exit(1);
});
