#!/usr/bin/env node

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import * as yaml from "js-yaml";

const require = createRequire(import.meta.url);

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function stablePortalId(entry) {
  const existing = typeof entry?.id === "string" ? entry.id.trim() : "";
  if (existing && /^[a-zA-Z0-9_-]{3,80}$/.test(existing)) return existing;
  const name = String(entry?.name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const careersUrl = String(entry?.careers_url ?? entry?.api ?? "").trim().toLowerCase();
  const provider = String(entry?.provider ?? "auto").trim().toLowerCase();
  const hash = createHash("sha256").update(`${name}|${careersUrl}|${provider}`).digest("hex").slice(0, 12);
  return `portal_${hash}`;
}

export function extractPortalExtractions(yamlText) {
  if (!yamlText || !yamlText.trim()) return [];
  const doc = yaml.load(yamlText);
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return [];
  const companies = doc.tracked_companies;
  if (!Array.isArray(companies)) return [];
  const rows = [];
  for (const raw of companies) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const ext = raw.extraction;
    if (!ext || typeof ext !== "object" || Array.isArray(ext)) continue;
    const portalId = stablePortalId(raw);
    rows.push({
      portalId,
      portalName: String(raw.name || portalId).trim().slice(0, 160),
      careersUrl: String(raw.careers_url || raw.api || "").trim(),
      provider: String(raw.provider || "generic-web").trim().slice(0, 64),
      enabled: raw.enabled !== false ? 1 : 0,
      extractionMode: String(ext.mode || "schema").trim().slice(0, 32),
      extractionVersion: Math.max(1, Number(ext.version) || 1),
      extractionJson: JSON.stringify(ext),
    });
  }
  return rows;
}

function resolveMysqlConfig() {
  const rawUrl = (process.env.MYSQL_URL || process.env.CAREER_OPS_MYSQL_URL || process.env.DATABASE_URL || "").trim();
  let host = (process.env.CAREER_OPS_MYSQL_HOST || process.env.MYSQL_HOST || "").trim();
  let user = (process.env.CAREER_OPS_MYSQL_USER || process.env.MYSQL_USER || "").trim();
  let password = process.env.CAREER_OPS_MYSQL_PASSWORD ?? process.env.MYSQL_PASSWORD ?? "";
  let database = (process.env.CAREER_OPS_MYSQL_DATABASE || process.env.MYSQL_DATABASE || "").trim();
  let port = Number(process.env.CAREER_OPS_MYSQL_PORT || process.env.MYSQL_PORT || 3306);
  let sslMode = (process.env.MYSQL_SSL || "").trim().toUpperCase();
  if (rawUrl) {
    const parsed = new URL(rawUrl);
    if (parsed.hostname) host = parsed.hostname;
    if (parsed.port) port = Number(parsed.port);
    if (parsed.username) user = decodeURIComponent(parsed.username);
    if (parsed.password) password = decodeURIComponent(parsed.password);
    const dbPath = parsed.pathname.replace(/^\/+/, "");
    if (dbPath) database = dbPath;
    const qSsl = (parsed.searchParams.get("ssl-mode") || parsed.searchParams.get("sslMode") || "").trim().toUpperCase();
    if (qSsl) sslMode = qSsl;
  }
  if (!host || !user || !database) return null;
  const opts = { host, port, user, password, database, timezone: "Z" };
  const caPath = (process.env.MYSQL_SSL_CA || "").trim();
  if (caPath && fs.existsSync(caPath)) {
    opts.ssl = { ca: fs.readFileSync(caPath, "utf8"), rejectUnauthorized: true };
  } else if (sslMode === "REQUIRED" || sslMode === "TRUE" || sslMode === "1") {
    opts.ssl = { rejectUnauthorized: false };
  }
  return opts;
}

function discoverPortalsFiles(rootDir) {
  const targets = [];
  const usersDir = path.join(rootDir, "users");
  if (fs.existsSync(usersDir)) {
    for (const entry of fs.readdirSync(usersDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const username = entry.name.trim().toLowerCase();
      if (!username) continue;
      const file = path.join(usersDir, entry.name, "portals.yml");
      if (fs.existsSync(file)) {
        targets.push({ username, file });
      }
    }
  }
  const rootFile = path.join(rootDir, "portals.yml");
  if (fs.existsSync(rootFile) && targets.length === 0) {
    targets.push({ username: "default", file: rootFile });
  }
  return targets;
}

async function main() {
  const scriptDir = path.dirname(new URL(import.meta.url).pathname);
  const webDir = path.resolve(scriptDir, "..");
  const rootDir = path.resolve(webDir, "..");

  loadEnvFile(path.join(rootDir, ".env.mysql"));
  loadEnvFile(path.join(webDir, ".env.local"));
  loadEnvFile(path.join(webDir, ".env"));
  loadEnvFile(path.join(rootDir, ".env"));

  const cfg = resolveMysqlConfig();
  if (!cfg) {
    console.error("MySQL config not found in env (set CAREER_OPS_MYSQL_URL / MYSQL_HOST, USER, DATABASE).");
    process.exitCode = 1;
    return;
  }

  const mysql = require("mysql2/promise");
  const conn = await mysql.createConnection(cfg);

  try {
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS co_user_portals_config (
        owner_username VARCHAR(120) NOT NULL PRIMARY KEY,
        yaml_content MEDIUMTEXT NOT NULL,
        content_hash VARCHAR(64) NOT NULL,
        updated_at BIGINT NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await conn.execute(`
      CREATE TABLE IF NOT EXISTS co_portal_extractions (
        id VARCHAR(191) NOT NULL PRIMARY KEY,
        owner_username VARCHAR(120) NOT NULL,
        portal_id VARCHAR(80) NOT NULL,
        portal_name VARCHAR(160) NOT NULL,
        careers_url TEXT NOT NULL,
        provider VARCHAR(64) NOT NULL DEFAULT 'generic-web',
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        extraction_mode VARCHAR(32) NOT NULL DEFAULT 'schema',
        extraction_version INT NOT NULL DEFAULT 1,
        extraction_json LONGTEXT NOT NULL,
        updated_at BIGINT NOT NULL,
        UNIQUE KEY uq_co_portal_ext_owner_portal (owner_username, portal_id),
        INDEX idx_co_portal_ext_owner (owner_username)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const targets = discoverPortalsFiles(rootDir);
    if (targets.length === 0) {
      console.log("No portals.yml files found.");
      return;
    }

    const now = Date.now();
    let totalUsers = 0;
    let totalExtractions = 0;

    for (const { username, file } of targets) {
      const yamlText = fs.readFileSync(file, "utf8");
      if (!yamlText.trim()) continue;
      const hash = createHash("sha256").update(yamlText, "utf8").digest("hex");
      await conn.execute(
        `INSERT INTO co_user_portals_config (owner_username, yaml_content, content_hash, updated_at)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           yaml_content = VALUES(yaml_content),
           content_hash = VALUES(content_hash),
           updated_at = VALUES(updated_at)`,
        [username, yamlText, hash, now],
      );
      totalUsers += 1;

      const extractions = extractPortalExtractions(yamlText);
      for (const row of extractions) {
        const id = `${username}:${row.portalId}`.slice(0, 191);
        await conn.execute(
          `INSERT INTO co_portal_extractions (id, owner_username, portal_id, portal_name, careers_url, provider, enabled, extraction_mode, extraction_version, extraction_json, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             portal_name = VALUES(portal_name),
             careers_url = VALUES(careers_url),
             provider = VALUES(provider),
             enabled = VALUES(enabled),
             extraction_mode = VALUES(extraction_mode),
             extraction_version = VALUES(extraction_version),
             extraction_json = VALUES(extraction_json),
             updated_at = VALUES(updated_at)`,
          [
            id,
            username,
            row.portalId,
            row.portalName,
            row.careersUrl,
            row.provider,
            row.enabled,
            row.extractionMode,
            row.extractionVersion,
            row.extractionJson,
            now,
          ],
        );
        totalExtractions += 1;
      }
      console.log(`Synced user="${username}" (${path.relative(rootDir, file)}): ${extractions.length} extraction config(s).`);
    }

    console.log(`DONE: synced ${totalUsers} user(s), ${totalExtractions} portal extraction row(s) to MySQL.`);
  } finally {
    await conn.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error("sync-portals-to-mysql failed:", err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
