import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";

const globalForMysql = globalThis as typeof globalThis & {
  __coMysqlPool?: mysql.Pool;
  __coMysqlSchemaReady?: Promise<void>;
  __coMysqlEnvLoaded?: boolean;
};

function loadMysqlEnvOnce(): void {
  if (globalForMysql.__coMysqlEnvLoaded) return;
  globalForMysql.__coMysqlEnvLoaded = true;
  try {
    const root = resolveCodeRoot(process.cwd(), process.env);
    const envPath = path.join(root, ".env.mysql");
    if (!fs.existsSync(envPath)) return;
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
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
  } catch {
  }
}

export function isMysqlEnabled(): boolean {
  loadMysqlEnvOnce();
  if (process.env.CAREER_OPS_STORAGE === "file") return false;
  if (process.env.CAREER_OPS_STORAGE === "mysql") return true;
  return Boolean(process.env.CAREER_OPS_MYSQL_URL || process.env.MYSQL_HOST);
}

export function getMysqlPool(): mysql.Pool {
  loadMysqlEnvOnce();
  if (!globalForMysql.__coMysqlPool) {
    if (process.env.CAREER_OPS_MYSQL_URL) {
      globalForMysql.__coMysqlPool = mysql.createPool(process.env.CAREER_OPS_MYSQL_URL);
    } else {
      globalForMysql.__coMysqlPool = mysql.createPool({
        host: process.env.MYSQL_HOST || "127.0.0.1",
        port: Number(process.env.MYSQL_PORT || "3306"),
        user: process.env.MYSQL_USER || "career_ops",
        password: process.env.MYSQL_PASSWORD || "",
        database: process.env.MYSQL_DATABASE || "career_ops",
        waitForConnections: true,
        connectionLimit: 10,
        enableKeepAlive: true,
        connectTimeout: 10_000,
      });
    }
  }
  return globalForMysql.__coMysqlPool;
}

export async function ensureMysqlSchema(): Promise<void> {
  if (!globalForMysql.__coMysqlSchemaReady) {
    globalForMysql.__coMysqlSchemaReady = (async () => {
      const pool = getMysqlPool();
      const stmts = [
        `CREATE TABLE IF NOT EXISTS co_users (
          username VARCHAR(64) NOT NULL PRIMARY KEY,
          display_name VARCHAR(128) NOT NULL DEFAULT '',
          role VARCHAR(64) NOT NULL DEFAULT 'operator',
          active TINYINT(1) NOT NULL DEFAULT 1,
          salt VARCHAR(128) NOT NULL,
          password_hash VARCHAR(256) NOT NULL,
          created_at VARCHAR(64) NULL,
          last_login_at VARCHAR(64) NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_roles (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          name VARCHAR(128) NOT NULL,
          description TEXT NULL,
          is_system TINYINT(1) NOT NULL DEFAULT 0,
          permissions JSON NOT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_meta (
          meta_key VARCHAR(64) NOT NULL PRIMARY KEY,
          meta_value JSON NOT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_sessions (
          sid VARCHAR(128) NOT NULL PRIMARY KEY,
          username VARCHAR(64) NOT NULL,
          created_at BIGINT NOT NULL,
          INDEX idx_co_sessions_username (username)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_api_tokens (
          id VARCHAR(64) NOT NULL PRIMARY KEY,
          name VARCHAR(128) NOT NULL,
          username VARCHAR(64) NOT NULL,
          token_hash VARCHAR(128) NOT NULL,
          prefix VARCHAR(32) NOT NULL,
          acls JSON NOT NULL,
          expires_at VARCHAR(64) NULL,
          active TINYINT(1) NOT NULL DEFAULT 1,
          created_at VARCHAR(64) NOT NULL,
          last_used_at VARCHAR(64) NULL,
          UNIQUE KEY uq_co_api_tokens_hash (token_hash),
          INDEX idx_co_api_tokens_username (username)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
        `CREATE TABLE IF NOT EXISTS co_traffic_logs (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          ts VARCHAR(64) NOT NULL,
          username VARCHAR(64) NOT NULL,
          ip VARCHAR(128) NOT NULL DEFAULT '-',
          category VARCHAR(32) NOT NULL DEFAULT 'API',
          method VARCHAR(16) NOT NULL DEFAULT 'GET',
          path VARCHAR(300) NOT NULL DEFAULT '/',
          status INT NOT NULL DEFAULT 200,
          detail VARCHAR(300) NOT NULL DEFAULT '',
          duration_ms INT NULL,
          user_agent VARCHAR(160) NULL,
          auth_type VARCHAR(32) NULL,
          token_id VARCHAR(64) NULL,
          token_name VARCHAR(128) NULL,
          INDEX idx_co_traffic_ts (ts),
          INDEX idx_co_traffic_user_ts (username, ts)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      ];
      for (const s of stmts) {
        await pool.query(s);
      }
    })();
  }
  await globalForMysql.__coMysqlSchemaReady;
}
