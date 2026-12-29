#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const mysql = require("mysql2/promise");

const GROUP_A_TABLES = [
  "co_users",
  "co_roles",
  "co_permissions",
  "co_api_tokens",
  "co_api_endpoint_settings",
  "co_user_ai_config",
  "co_user_env",
  "co_user_templates",
  "co_user_text_files",
  "co_prompt_guide_items",
  "co_portal_credentials",
  "co_portal_sessions",
  "co_portal_discovered_jobs",
  "co_portal_extractions",
  "co_core_update_rules",
  "co_core_update_history",
];

const GROUP_B_TABLES = [
  "co_job_runs",
  "co_job_queue",
  "co_scheduler_heartbeat",
  "co_sessions",
  "co_meta",
  "co_ai_usage",
  "co_ai_usage_models",
  "co_user_provider_quota_cache",
  "co_error_logs",
  "co_traffic_logs",
];

const TABLE_GROUP_MAP = new Map();
for (const t of GROUP_A_TABLES) TABLE_GROUP_MAP.set(t, "a");
for (const t of GROUP_B_TABLES) TABLE_GROUP_MAP.set(t, "b");

const SAFE_TABLE_RE = /^co_[a-z0-9_]+$/;
const SAFE_COL_RE = /^[a-zA-Z0-9_]+$/;
const RESTORE_BATCH_SIZE = 100;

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
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function parseArgs(argv) {
  const opts = {
    direction: "backup",
    source: "u3",
    group: "all",
    tables: [],
    dryRun: false,
    overwrite: false,
    onlyEmpty: false,
    noU3: false,
  };
  for (const arg of argv) {
    if (arg.startsWith("--direction=")) opts.direction = arg.slice("--direction=".length).trim();
    else if (arg.startsWith("--source=")) opts.source = arg.slice("--source=".length).trim();
    else if (arg.startsWith("--group=")) opts.group = arg.slice("--group=".length).trim();
    else if (arg.startsWith("--tables=")) {
      opts.tables = arg
        .slice("--tables=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--overwrite") opts.overwrite = true;
    else if (arg === "--only-empty") opts.onlyEmpty = true;
    else if (arg === "--no-u3") opts.noU3 = true;
  }
  return opts;
}

function getU3Client() {
  if (process.env.CAREER_OPS_U3 === "0" || process.env.CAREER_OPS_STORAGE === "file") return null;
  const endpoint = (process.env.U3_ENDPOINT || process.env.S3_ENDPOINT || "https://u3.altare.global").trim();
  const region = (process.env.U3_REGION || process.env.S3_REGION || "auto").trim();
  const bucket = (process.env.U3_BUCKET || process.env.S3_BUCKET || "").trim();
  const accessKeyId = (
    process.env.U3_ACCESS_KEY_ID ||
    process.env.S3_ACCESS_KEY_ID ||
    process.env.AWS_ACCESS_KEY_ID ||
    ""
  ).trim();
  const secretAccessKey = (
    process.env.U3_SECRET_ACCESS_KEY ||
    process.env.S3_SECRET_ACCESS_KEY ||
    process.env.AWS_SECRET_ACCESS_KEY ||
    ""
  ).trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    bucket,
    client: new S3Client({
      endpoint,
      region,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    }),
  };
}

function createMysqlConnectionConfig() {
  const url = (process.env.MYSQL_URL || process.env.CAREER_OPS_MYSQL_URL || "").trim();
  if (url) {
    const parsed = new URL(url);
    return {
      host: parsed.hostname,
      port: Number(parsed.port || 3306),
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: parsed.pathname.replace(/^\/+/, ""),
      ssl: { rejectUnauthorized: false },
    };
  }
  return {
    host: process.env.MYSQL_HOST || "127.0.0.1",
    port: Number(process.env.MYSQL_PORT || 3306),
    user: process.env.MYSQL_USER || "",
    password: process.env.MYSQL_PASSWORD || "",
    database: process.env.MYSQL_DATABASE || "",
    ssl: { rejectUnauthorized: false },
  };
}

function resolveTargets(group, requestedTables) {
  if (requestedTables.length > 0) {
    const out = [];
    const seen = new Set();
    for (const name of requestedTables) {
      if (!SAFE_TABLE_RE.test(name) || seen.has(name)) continue;
      const mapped = TABLE_GROUP_MAP.get(name);
      if (!mapped) throw new Error(`Unsupported table: ${name}`);
      if (group !== "all" && mapped !== group) continue;
      seen.add(name);
      out.push({ table: name, group: mapped });
    }
    return out;
  }
  const out = [];
  if (group === "a" || group === "all") {
    for (const table of GROUP_A_TABLES) out.push({ table, group: "a" });
  }
  if (group === "b" || group === "all") {
    for (const table of GROUP_B_TABLES) out.push({ table, group: "b" });
  }
  return out;
}

function serializeValue(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 19).replace("T", " ");
  if (Buffer.isBuffer(value)) return { __type: "buffer", base64: value.toString("base64") };
  return value;
}

function deserializeValue(value) {
  if (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    value.__type === "buffer" &&
    typeof value.base64 === "string"
  ) {
    return Buffer.from(value.base64, "base64");
  }
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) {
    return value.slice(0, 19).replace("T", " ");
  }
  return value;
}

async function bodyToUtf8(body) {
  const chunks = [];
  for await (const chunk of body) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

function writeLocalAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, content, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.direction !== "backup" && opts.direction !== "restore") {
    throw new Error("Invalid --direction. Use backup or restore.");
  }
  if (opts.source !== "u3" && opts.source !== "local") {
    throw new Error("Invalid --source. Use u3 or local.");
  }
  if (opts.group !== "a" && opts.group !== "b" && opts.group !== "all") {
    throw new Error("Invalid --group. Use a, b, or all.");
  }

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const root = (process.env.CAREER_OPS_CODE_ROOT || "").trim() ? path.resolve(process.cwd(), process.env.CAREER_OPS_CODE_ROOT.trim()) : path.resolve(scriptDir, "../..");
  loadEnvFile(path.join(root, ".env.mysql"));
  loadEnvFile(path.join(root, ".env.u3"));
  const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || root;
  const u3 = opts.noU3 ? null : getU3Client();
  const targets = resolveTargets(opts.group, opts.tables);
  const conn = await mysql.createConnection(createMysqlConnectionConfig());

  try {
    for (const target of targets) {
      const localPath = path.join(dataRoot, ".career-ops-web", "mysql-backups", target.group, `${target.table}.json`);
      const u3Key = `system/backups/mysql/${target.group}/${target.table}.json`;

      if (opts.direction === "backup") {
        const [existsRows] = await conn.query(
          "SELECT 1 AS ok FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1",
          [target.table],
        );
        if (existsRows.length === 0) {
          console.log(`[SKIP] ${target.table} (${target.group}): table_not_found`);
          continue;
        }
        const [rows] = await conn.query(`SELECT * FROM \`${target.table}\``);
        const serialized = rows.map((row) => {
          const out = {};
          for (const [k, v] of Object.entries(row)) out[k] = serializeValue(v);
          return out;
        });
        const payload = `${JSON.stringify({
          version: 1,
          table: target.table,
          group: target.group,
          updatedAt: new Date().toISOString(),
          rowCount: serialized.length,
          rows: serialized,
        })}\n`;

        let u3Status = "skipped";
        if (!opts.dryRun) {
          writeLocalAtomic(localPath, payload);
          if (u3) {
            await u3.client.send(
              new PutObjectCommand({
                Bucket: u3.bucket,
                Key: u3Key,
                Body: Buffer.from(payload, "utf8"),
                ContentType: "application/json",
              }),
            );
            u3Status = "uploaded";
          } else {
            u3Status = "disabled";
          }
        } else {
          u3Status = "dry-run";
        }
        console.log(`[BACKUP] ${target.table} (${target.group}): rows=${serialized.length} local=${opts.dryRun ? "dry-run" : "saved"} u3=${u3Status}`);
        continue;
      }

      let raw = null;
      if (opts.source === "u3") {
        if (!u3) {
          console.log(`[SKIP] ${target.table} (${target.group}): u3_disabled`);
          continue;
        }
        try {
          const res = await u3.client.send(new GetObjectCommand({ Bucket: u3.bucket, Key: u3Key }));
          raw = res.Body ? await bodyToUtf8(res.Body) : null;
        } catch (err) {
          const status = err?.$metadata?.httpStatusCode;
          if (err?.name !== "NoSuchKey" && status !== 404) throw err;
        }
      } else if (fs.existsSync(localPath)) {
        raw = fs.readFileSync(localPath, "utf8");
      }

      if (!raw) {
        console.log(`[SKIP] ${target.table} (${target.group}): snapshot_missing`);
        continue;
      }
      const parsed = JSON.parse(raw);
      const rows = Array.isArray(parsed?.rows) ? parsed.rows : [];
      if (rows.length === 0) {
        console.log(`[SKIP] ${target.table} (${target.group}): snapshot_empty`);
        continue;
      }

      if (opts.onlyEmpty) {
        const [cntRows] = await conn.query(`SELECT COUNT(*) AS cnt FROM \`${target.table}\``);
        if (Number(cntRows[0]?.cnt || 0) > 0) {
          console.log(`[SKIP] ${target.table} (${target.group}): mysql_not_empty`);
          continue;
        }
      }

      const [colRows] = await conn.query(
        "SELECT COLUMN_NAME AS col FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
        [target.table],
      );
      const colSet = new Set(colRows.map((r) => String(r.col || "")).filter((c) => SAFE_COL_RE.test(c)));
      const keySet = new Set();
      for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        for (const k of Object.keys(row)) {
          if (colSet.has(k) && SAFE_COL_RE.test(k)) keySet.add(k);
        }
      }
      const columns = Array.from(keySet);
      if (columns.length === 0) {
        console.log(`[SKIP] ${target.table} (${target.group}): no_matching_columns`);
        continue;
      }

      if (opts.dryRun) {
        console.log(`[RESTORE] ${target.table} (${target.group}): source=${opts.source} rows=${rows.length} mode=dry-run`);
        continue;
      }

      const colList = columns.map((c) => `\`${c}\``).join(", ");
      const rowPlaceholders = `(${columns.map(() => "?").join(", ")})`;
      const prefix = opts.overwrite ? "INSERT INTO" : "INSERT IGNORE INTO";
      const updateClause = opts.overwrite
        ? ` ON DUPLICATE KEY UPDATE ${columns.map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(", ")}`
        : "";

      let affected = 0;
      for (let i = 0; i < rows.length; i += RESTORE_BATCH_SIZE) {
        const batch = rows.slice(i, i + RESTORE_BATCH_SIZE);
        const values = [];
        const groups = [];
        for (const row of batch) {
          if (!row || typeof row !== "object") continue;
          groups.push(rowPlaceholders);
          for (const col of columns) {
            values.push(col in row ? deserializeValue(row[col]) : null);
          }
        }
        if (groups.length === 0) continue;
        const sql = `${prefix} \`${target.table}\` (${colList}) VALUES ${groups.join(", ")}${updateClause}`;
        const [result] = await conn.query(sql, values);
        affected += Number(result.affectedRows || 0);
      }
      console.log(`[RESTORE] ${target.table} (${target.group}): source=${opts.source} sourceRows=${rows.length} affected=${affected}`);
    }
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error("[sync-mysql-backup] error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
