async function runApiAclCleanup(pool, payload) {
  const removeAcls = Array.isArray(payload?.removeAcls)
    ? payload.removeAcls.map((x) => String(x).trim()).filter(Boolean)
    : [];
  if (removeAcls.length === 0) return { scanned: 0, updated: 0, deactivated: 0 };
  const removeSet = new Set(removeAcls);
  const [rows] = await pool.query(
    "SELECT id, acls_json, active FROM co_api_tokens WHERE deleted_at IS NULL",
  );
  let updated = 0;
  let deactivated = 0;
  const scanned = Array.isArray(rows) ? rows.length : 0;
  if (Array.isArray(rows)) {
    for (const r of rows) {
      let arr = [];
      try {
        const parsed = JSON.parse(String(r.acls_json || "[]"));
        if (Array.isArray(parsed)) arr = parsed.map((x) => String(x));
      } catch {
        continue;
      }
      const next = arr.filter((a) => !removeSet.has(a));
      if (next.length !== arr.length) {
        const nextActive = next.length === 0 ? 0 : Number(r.active ?? 1);
        if (next.length === 0 && Number(r.active ?? 1) !== 0) deactivated += 1;
        await pool.execute(
          "UPDATE co_api_tokens SET acls_json = ?, active = ? WHERE id = ?",
          [JSON.stringify(next), nextActive, String(r.id)],
        );
        updated += 1;
      }
    }
  }
  return { scanned, updated, deactivated, removeAcls };
}

const PUBLIC_API_JOB_TYPES = new Set([
  "tailored_cv",
  "tailored_cv_v2",
  "application_kit",
  "application_kit_v2",
  "cv_ingest",
  "cover_letter",
  "job_evaluation",
  "form_answers",
  "cv_studio_rewrite",
  "apply_prefill",
  "assistant",
  "explore",
  "portal_scan",
  "api_acl_cleanup",
  "scheduled_scan_webhook",
]);

function isPublicApiJob(p) {
  return Boolean(p && PUBLIC_API_JOB_TYPES.has(p.jobType));
}

function publicApiPathForJobType(jobType) {
  if (jobType === "tailored_cv_v2") return "/api/v2/tailored-cv";
  if (jobType === "application_kit_v2") return "/api/v2/application-kit";
  return `/api/v1/${String(jobType || "unknown").replace(/_/g, "-")}`;
}

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const rootDir = path.resolve(import.meta.dirname, "..");
const requireFromWeb = createRequire(path.join(rootDir, "web", "package.json"));
const mysql = requireFromWeb("mysql2/promise");
let S3Pkg = null;
try { S3Pkg = requireFromWeb("@aws-sdk/client-s3"); } catch {}

const STALE_PROCESSING_MS = 30 * 60 * 1000;
const POLL_MS = 10_000;
const WORKER_HOST = os.hostname();
const SYNC_TEXT_EXTS = new Set([".md", ".txt", ".yml", ".yaml", ".json", ".csv"]);

function loadEnvFile(name) {
  const envFile = path.join(rootDir, name);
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

function loadEnvMysql() {
  loadEnvFile(".env.mysql");
  loadEnvFile(".env.u3");
}

function getWorkerS3Client() {
  if (!S3Pkg || process.env.CAREER_OPS_U3 === "0" || process.env.CAREER_OPS_STORAGE === "file") return null;
  const endpoint = (process.env.U3_ENDPOINT || process.env.S3_ENDPOINT || "https://u3.altare.global").trim();
  const region = (process.env.U3_REGION || process.env.S3_REGION || "auto").trim();
  const bucket = (process.env.U3_BUCKET || process.env.S3_BUCKET || "").trim();
  const accessKeyId = (process.env.U3_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (process.env.U3_SECRET_ACCESS_KEY || process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || "").trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    client: new S3Pkg.S3Client({
      endpoint,
      region,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    }),
    bucket,
  };
}

async function hydrateUserTemplatesFromU3(pool, username, userDir) {
  const s3 = getWorkerS3Client();
  if (!s3) return;
  let rows = [];
  try {
    const [r] = await pool.query(
      "SELECT rel_path, updated_at_ms FROM co_user_templates WHERE username = ?",
      [username],
    );
    if (Array.isArray(r)) rows = r;
  } catch {
    return;
  }
  const resolvedBase = path.resolve(userDir);
  for (const row of rows) {
    const rel = String(row.rel_path || "").replace(/\\/g, "/").replace(/^\/+/, "");
    if (!rel) continue;
    const abs = path.resolve(resolvedBase, rel);
    if (!abs.startsWith(resolvedBase + path.sep)) continue;
    const remoteMs = Number(row.updated_at_ms || 0);
    if (fs.existsSync(abs) && fs.statSync(abs).mtimeMs >= remoteMs) continue;
    try {
      const obj = await s3.client.send(
        new S3Pkg.GetObjectCommand({ Bucket: s3.bucket, Key: `users/${username}/${rel}` }),
      );
      const chunks = [];
      for await (const chunk of obj.Body) chunks.push(Buffer.from(chunk));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, Buffer.concat(chunks));
    } catch {}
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

  const useSsl = sslMode && !["DISABLED", "FALSE", "0", "NONE"].includes(sslMode);
  return {
    host,
    port,
    user,
    password,
    database,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

async function ensureWorkerTables(pool) {
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS co_user_text_files (
      username VARCHAR(64) NOT NULL,
      rel_path VARCHAR(255) NOT NULL,
      content MEDIUMTEXT NOT NULL,
      updated_at_ms BIGINT NOT NULL,
      PRIMARY KEY (username, rel_path)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS co_scheduled_jobs (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      username VARCHAR(64) NOT NULL,
      name VARCHAR(120) NOT NULL,
      engine VARCHAR(32) NOT NULL DEFAULT 'full',
      status VARCHAR(32) NOT NULL DEFAULT 'active',
      every_val INT NOT NULL DEFAULT 1,
      unit VARCHAR(16) NOT NULL DEFAULT 'hours',
      timezone VARCHAR(80) NOT NULL DEFAULT 'UTC',
      start_at VARCHAR(40) NOT NULL,
      next_run_at VARCHAR(40) DEFAULT NULL,
      last_run_at VARCHAR(40) DEFAULT NULL,
      payload LONGTEXT NOT NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_co_sched_user (username, status),
      INDEX idx_co_sched_due (status, next_run_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS co_job_queue (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      job_id VARCHAR(64) NOT NULL,
      username VARCHAR(64) NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'pending',
      attempts INT NOT NULL DEFAULT 0,
      max_attempts INT NOT NULL DEFAULT 3,
      worker_host VARCHAR(120) DEFAULT NULL,
      last_error TEXT DEFAULT NULL,
      payload LONGTEXT NOT NULL,
      available_at BIGINT NOT NULL,
      reserved_at BIGINT DEFAULT NULL,
      finished_at BIGINT DEFAULT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_co_queue_poll (status, available_at),
      INDEX idx_co_queue_job (job_id, status),
      INDEX idx_co_queue_user (username, status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS co_job_runs (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      queue_id VARCHAR(64) DEFAULT NULL,
      job_id VARCHAR(64) NOT NULL,
      username VARCHAR(64) NOT NULL,
      worker_host VARCHAR(120) NOT NULL,
      status VARCHAR(16) NOT NULL,
      roles_found INT NOT NULL DEFAULT 0,
      attempt INT NOT NULL DEFAULT 1,
      duration_ms INT DEFAULT NULL,
      stdout_tail MEDIUMTEXT DEFAULT NULL,
      error_message TEXT DEFAULT NULL,
      started_at VARCHAR(40) NOT NULL,
      finished_at VARCHAR(40) DEFAULT NULL,
      INDEX idx_co_runs_user (username, started_at),
      INDEX idx_co_runs_job (job_id, started_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS co_ai_usage (
      username VARCHAR(64) NOT NULL PRIMARY KEY,
      total_tokens BIGINT NOT NULL DEFAULT 0,
      input_tokens BIGINT NOT NULL DEFAULT 0,
      output_tokens BIGINT NOT NULL DEFAULT 0,
      total_usd DOUBLE NOT NULL DEFAULT 0,
      total_idr DOUBLE NOT NULL DEFAULT 0,
      requests BIGINT NOT NULL DEFAULT 0,
      last_provider VARCHAR(64) NOT NULL DEFAULT '',
      last_model VARCHAR(128) NOT NULL DEFAULT '',
      updated_at VARCHAR(40) DEFAULT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS co_ai_usage_models (
      username VARCHAR(64) NOT NULL,
      provider VARCHAR(64) NOT NULL,
      model VARCHAR(128) NOT NULL,
      total_tokens BIGINT NOT NULL DEFAULT 0,
      input_tokens BIGINT NOT NULL DEFAULT 0,
      output_tokens BIGINT NOT NULL DEFAULT 0,
      total_usd DOUBLE NOT NULL DEFAULT 0,
      total_idr DOUBLE NOT NULL DEFAULT 0,
      requests BIGINT NOT NULL DEFAULT 0,
      cost_source VARCHAR(16) NOT NULL DEFAULT 'estimated',
      updated_at VARCHAR(40) DEFAULT NULL,
      PRIMARY KEY (username, provider, model),
      INDEX idx_co_ai_models_user (username, total_tokens)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS co_traffic_logs (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS co_error_logs (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      ts VARCHAR(64) NOT NULL,
      request_id VARCHAR(64) NULL,
      username VARCHAR(64) NOT NULL DEFAULT '-',
      ip VARCHAR(128) NOT NULL DEFAULT '-',
      source VARCHAR(32) NOT NULL DEFAULT 'worker',
      method VARCHAR(16) NOT NULL DEFAULT 'JOB',
      path VARCHAR(300) NOT NULL DEFAULT '/',
      status INT NOT NULL DEFAULT 500,
      error_name VARCHAR(128) NOT NULL DEFAULT 'Error',
      error_message TEXT NOT NULL,
      file_name VARCHAR(300) NULL,
      line_number INT NULL,
      column_number INT NULL,
      function_name VARCHAR(160) NULL,
      stack_trace MEDIUMTEXT NULL,
      context_json MEDIUMTEXT NULL,
      INDEX idx_co_err_ts (ts),
      INDEX idx_co_err_req (request_id),
      INDEX idx_co_err_user (username, ts),
      INDEX idx_co_err_src (source, ts)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS co_scheduler_heartbeat (
      worker_host VARCHAR(128) NOT NULL PRIMARY KEY,
      last_tick_at BIGINT NOT NULL,
      last_tick_iso VARCHAR(40) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'ok',
      last_error TEXT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

function workerSpoolPath() {
  return path.join(rootDir, ".mysql-spool.jsonl");
}

function parseStackLocation(stack) {
  const lines = String(stack || "").split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith("at ")) continue;
    const m1 = line.match(/^at\s+(.+?)\s+\((.+):(\d+):(\d+)\)$/);
    const m2 = !m1 ? line.match(/^at\s+(.+):(\d+):(\d+)$/) : null;
    const fn = m1 ? m1[1] : null;
    const file = m1 ? m1[2] : m2 ? m2[1] : null;
    const ln = m1 ? Number(m1[3]) : m2 ? Number(m2[2]) : null;
    const col = m1 ? Number(m1[4]) : m2 ? Number(m2[3]) : null;
    if (file && !file.startsWith("node:")) {
      return {
        fileName: file.slice(0, 300),
        lineNumber: Number.isFinite(ln) ? ln : null,
        columnNumber: Number.isFinite(col) ? col : null,
        functionName: fn ? fn.slice(0, 160) : null,
      };
    }
  }
  return { fileName: null, lineNumber: null, columnNumber: null, functionName: null };
}

function enqueueWorkerSpool(item) {
  try {
    const file = workerSpoolPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const rec = { ...item, createdAt: new Date().toISOString(), attempts: 0 };
    fs.appendFileSync(file, JSON.stringify(rec) + "\n", "utf8");
  } catch (e) {
    console.error("[queue-worker] Spool write failed:", e?.message || e);
  }
}

async function replaySpoolItem(pool, rec) {
  const p = rec.payload || {};
  if (rec.type === "error_log") {
    await pool.execute(
      `INSERT INTO co_error_logs (ts, request_id, username, ip, source, method, path, status, error_name, error_message, file_name, line_number, column_number, function_name, stack_trace, context_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [String(p.ts || "").slice(0, 64), p.requestId ? String(p.requestId).slice(0, 64) : null, String(p.username || "-").slice(0, 64), String(p.ip || "-").slice(0, 128), String(p.source || "worker").slice(0, 32), String(p.method || "JOB").slice(0, 16), String(p.path || "/").slice(0, 300), Number(p.status || 500), p.errorName || "Error", p.errorMessage || "Unknown error", p.fileName ?? null, p.lineNumber ?? null, p.columnNumber ?? null, p.functionName ?? null, p.stackTrace ?? null, p.contextJson ?? null],
    );
    return;
  }
  if (rec.type === "traffic_log") {
    await pool.execute(
      `INSERT INTO co_traffic_logs (ts, request_id, username, ip, category, method, path, status, detail, duration_ms, user_agent, auth_type, token_id, token_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [String(p.ts || "").slice(0, 64), p.requestId ? String(p.requestId).slice(0, 64) : null, String(p.username || "-").slice(0, 64), String(p.ip || "-").slice(0, 128), String(p.category || "API").slice(0, 32), String(p.method || "GET").slice(0, 16), String(p.path || "/").slice(0, 300), Number(p.status || 200), String(p.detail || "").slice(0, 300), p.durationMs ?? null, p.userAgent ?? null, p.authType ?? null, p.tokenId ?? null, p.tokenName ?? null],
    );
    return;
  }
  if (rec.type === "ai_usage") {
    const reqCount = Math.max(1, Number(p.requests || 1));
    await pool.execute(
      `INSERT INTO co_ai_usage (username, total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, last_provider, last_model, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         total_tokens = total_tokens + VALUES(total_tokens),
         input_tokens = input_tokens + VALUES(input_tokens),
         output_tokens = output_tokens + VALUES(output_tokens),
         total_usd = total_usd + VALUES(total_usd),
         total_idr = total_idr + VALUES(total_idr),
         requests = requests + VALUES(requests),
         last_provider = VALUES(last_provider),
         last_model = VALUES(last_model),
         updated_at = VALUES(updated_at)`,
      [p.username, p.totalTokens, p.inputTokens, p.outputTokens, p.costUsd, p.costIdr, reqCount, p.provider, p.model, p.updatedAt],
    );
  }
}

async function flushWorkerSpoolIncremental(pool, maxBatch = 25) {
  const file = workerSpoolPath();
  if (!fs.existsSync(file)) return;
  const raw = fs.readFileSync(file, "utf8").trim();
  if (!raw) return;
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const head = lines.slice(0, maxBatch);
  const tail = lines.slice(maxBatch);
  const kept = [];
  for (const line of head) {
    try {
      const rec = JSON.parse(line);
      await replaySpoolItem(pool, rec);
    } catch {
      kept.push(line);
    }
  }
  const next = [...kept, ...tail];
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, next.length > 0 ? next.join("\n") + "\n" : "", "utf8");
  fs.renameSync(tmp, file);
}

async function recordWorkerErrorLog(pool, entry) {
  const errObj = entry.error instanceof Error ? entry.error : null;
  const errMsg = errObj ? errObj.message : String(entry.message || entry.error || "Worker error");
  const stackTrace = errObj?.stack || entry.stackTrace || null;
  const loc = parseStackLocation(stackTrace);
  const payload = {
    ts: new Date().toISOString(),
    requestId: entry.requestId ? String(entry.requestId).slice(0, 64) : null,
    username: String(entry.username || "worker").slice(0, 64),
    ip: String(entry.ip || WORKER_HOST).slice(0, 128),
    source: String(entry.source || "worker").slice(0, 32),
    method: String(entry.method || "JOB").slice(0, 16),
    path: String(entry.path || "/worker").slice(0, 300),
    status: Number(entry.status || 500),
    errorName: String(errObj?.name || entry.errorName || "Error").slice(0, 128),
    errorMessage: errMsg.slice(0, 4000),
    fileName: loc.fileName,
    lineNumber: loc.lineNumber,
    columnNumber: loc.columnNumber,
    functionName: loc.functionName,
    stackTrace: stackTrace ? String(stackTrace).slice(0, 16000) : null,
    contextJson: entry.context ? JSON.stringify(entry.context).slice(0, 16000) : null,
  };
  try {
    await pool.execute(
      `INSERT INTO co_error_logs (ts, request_id, username, ip, source, method, path, status, error_name, error_message, file_name, line_number, column_number, function_name, stack_trace, context_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [payload.ts, payload.requestId, payload.username, payload.ip, payload.source, payload.method, payload.path, payload.status, payload.errorName, payload.errorMessage, payload.fileName, payload.lineNumber, payload.columnNumber, payload.functionName, payload.stackTrace, payload.contextJson],
    );
  } catch {
    enqueueWorkerSpool({ type: "error_log", payload });
  }
}

async function recordSchedulerHeartbeat(pool, status = "ok", lastError = null) {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  try {
    const tickFile = path.join(rootDir, "data", "scheduled-jobs.json.tick");
    fs.mkdirSync(path.dirname(tickFile), { recursive: true });
    fs.writeFileSync(tickFile, nowIso + "\n", "utf8");
  } catch {}
  try {
    await pool.execute(
      `INSERT INTO co_scheduler_heartbeat (worker_host, last_tick_at, last_tick_iso, status, last_error)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         last_tick_at = VALUES(last_tick_at),
         last_tick_iso = VALUES(last_tick_iso),
         status = VALUES(status),
         last_error = VALUES(last_error)`,
      [WORKER_HOST, now, nowIso, status, lastError ? String(lastError).slice(0, 1000) : null],
    );
  } catch {}
}

async function appendWorkerTrafficLog(pool, entry) {
  try {
    await pool.execute(
      `INSERT INTO co_traffic_logs (ts, username, ip, category, method, path, status, detail, duration_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        new Date().toISOString(),
        String(entry.username || "worker").slice(0, 64),
        String(entry.ip || WORKER_HOST).slice(0, 128),
        String(entry.category || "WORKER").slice(0, 32),
        String(entry.method || "JOB").slice(0, 16),
        String(entry.path || "/worker").slice(0, 300),
        Number(entry.status || 200),
        String(entry.detail || "").slice(0, 300),
        typeof entry.durationMs === "number" && Number.isFinite(entry.durationMs) ? Math.max(0, Math.round(entry.durationMs)) : null,
      ],
    );
  } catch (err) {
    console.error("[queue-worker] co_traffic_logs insert failed:", err instanceof Error ? err.message : err);
  }
}

function computeNextRunIso(every, unit, fromMs) {
  const mult = unit === "minutes" ? 60_000 : unit === "days" ? 86_400_000 : 3_600_000;
  return new Date(fromMs + Math.max(1, Number(every || 1)) * mult).toISOString();
}

async function enqueueDueJobs(pool) {
  const nowIso = new Date().toISOString();
  const [rows] = await pool.query(
    "SELECT * FROM co_scheduled_jobs WHERE status = 'active' AND (next_run_at IS NULL OR next_run_at <= ?)",
    [nowIso],
  );
  for (const job of rows) {
    const [existing] = await pool.query(
      "SELECT id FROM co_job_queue WHERE job_id = ? AND status IN ('pending', 'processing') LIMIT 1",
      [job.id],
    );
    if (existing.length === 0) {
      await pool.execute(
        `INSERT INTO co_job_queue (id, job_id, username, status, attempts, max_attempts, payload, available_at)
         VALUES (?, ?, ?, 'pending', 0, 3, ?, ?)`,
        [randomUUID(), job.id, job.username, typeof job.payload === "string" ? job.payload : JSON.stringify(job.payload), Date.now()],
      );
    }
    const nextRunAt = computeNextRunIso(job.every_val, job.unit, Date.now());
    await pool.execute(
      "UPDATE co_scheduled_jobs SET next_run_at = ?, last_run_at = ? WHERE id = ?",
      [nextRunAt, nowIso, job.id],
    );
  }
}

async function recoverStaleProcessing(pool) {
  const cutoff = Date.now() - STALE_PROCESSING_MS;
  await pool.execute(
    "UPDATE co_job_queue SET status = 'failed', last_error = 'Worker timeout (stale processing)', finished_at = ? WHERE status = 'processing' AND reserved_at < ? AND attempts >= max_attempts",
    [Date.now(), cutoff],
  );
  await pool.execute(
    "UPDATE co_job_queue SET status = 'pending', reserved_at = NULL, available_at = ? WHERE status = 'processing' AND reserved_at < ? AND attempts < max_attempts",
    [Date.now(), cutoff],
  );
}

async function claimNextJob(pool) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const now = Date.now();
    const [rows] = await conn.query(
      "SELECT * FROM co_job_queue WHERE status = 'pending' AND available_at <= ? ORDER BY available_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED",
      [now],
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      await conn.commit();
      return null;
    }
    const item = rows[0];
    const nextAttempts = Number(item.attempts || 0) + 1;
    await conn.execute(
      "UPDATE co_job_queue SET status = 'processing', worker_host = ?, reserved_at = ?, attempts = ? WHERE id = ?",
      [WORKER_HOST, now, nextAttempts, item.id],
    );
    await conn.commit();
    return { ...item, attempts: nextAttempts };
  } catch (err) {
    try { await conn.rollback(); } catch {}
    throw err;
  } finally {
    conn.release();
  }
}

async function loadUserEnv(pool, username) {
  const [rows] = await pool.query("SELECT env_key, env_value FROM co_user_env WHERE username = ?", [username]);
  const env = { ...process.env };
  for (const r of rows) {
    env[String(r.env_key)] = String(r.env_value);
  }
  return env;
}

async function hydrateUserWorkspace(pool, item, userDir) {
  const [rows] = await pool.query(
    "SELECT rel_path, content, updated_at_ms FROM co_user_text_files WHERE username = ?",
    [item.username],
  );
  const resolvedBase = path.resolve(userDir);
  for (const row of rows) {
    const rel = String(row.rel_path || "").replace(/\\/g, "/").replace(/^\/+/, "");
    if (!rel) continue;
    const abs = path.resolve(resolvedBase, rel);
    if (!abs.startsWith(resolvedBase + path.sep)) continue;
    const remoteMs = Number(row.updated_at_ms || 0);
    let writeNeeded = true;
    if (fs.existsSync(abs)) {
      const localMs = fs.statSync(abs).mtimeMs;
      if (localMs >= remoteMs) writeNeeded = false;
    }
    if (writeNeeded) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, String(row.content || ""), "utf8");
    }
  }

  let isTailoredCv = false;
  try {
    const p = typeof item.payload === "string" ? JSON.parse(item.payload) : item.payload;
    if (isPublicApiJob(p)) isTailoredCv = true;
  } catch {}
  if (isTailoredCv) return;
  const schedPath = path.join(resolvedBase, "data", "scheduled-jobs.json");
  let store = { version: 1, jobs: [], queue: [], runs: [] };
  if (fs.existsSync(schedPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(schedPath, "utf8"));
      if (parsed && Array.isArray(parsed.jobs)) store = parsed;
    } catch {}
  }
  if (!store.jobs.some((j) => j && j.id === item.job_id)) {
    try {
      const jobPayload = typeof item.payload === "string" ? JSON.parse(item.payload) : item.payload;
      if (jobPayload && jobPayload.id) {
        store.jobs.push(jobPayload);
        fs.mkdirSync(path.dirname(schedPath), { recursive: true });
        fs.writeFileSync(schedPath, JSON.stringify(store, null, 2), "utf8");
      }
    } catch {}
  }
}

function collectModifiedFiles(dir, baseDir, sinceMs, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectModifiedFiles(full, baseDir, sinceMs, out);
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!SYNC_TEXT_EXTS.has(ext)) continue;
    const stat = fs.statSync(full);
    if (stat.mtimeMs < sinceMs || stat.size > 4 * 1024 * 1024) continue;
    const rel = path.relative(baseDir, full).replace(/\\/g, "/");
    out.push({ rel, full, mtimeMs: Math.round(stat.mtimeMs) });
  }
}

async function pushUpdatedUserFiles(pool, username, userDir, sinceMs) {
  const changed = [];
  collectModifiedFiles(userDir, userDir, sinceMs, changed);
  for (const file of changed) {
    try {
      const content = fs.readFileSync(file.full, "utf8");
      await pool.execute(
        `INSERT INTO co_user_text_files (username, rel_path, content, updated_at_ms)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE content = VALUES(content), updated_at_ms = VALUES(updated_at_ms)`,
        [username, file.rel, content, file.mtimeMs],
      );
    } catch {}
  }
}

async function loadPromptPipelineData(pool, username) {
  let masterTemplates = [];
  let presets = [];
  let userCfg = { selections: {}, templates: [] };
  const readMeta = async (key) => {
    try {
      const [rows] = await pool.query("SELECT meta_value FROM co_meta WHERE meta_key = ? LIMIT 1", [key]);
      if (Array.isArray(rows) && rows[0]?.meta_value) {
        return typeof rows[0].meta_value === "string" ? JSON.parse(rows[0].meta_value) : rows[0].meta_value;
      }
    } catch {}
    return null;
  };
  const mTpl = await readMeta("master_prompt_templates");
  if (Array.isArray(mTpl)) masterTemplates = mTpl;
  const mPre = await readMeta("master_pipeline_presets");
  if (Array.isArray(mPre)) presets = mPre;
  const cleanUser = String(username || "").trim();
  if (cleanUser) {
    const uCfg = await readMeta(`user_prompt_cfg:${cleanUser}`);
    if (uCfg && typeof uCfg === "object") {
      userCfg = {
        selections: uCfg.selections && typeof uCfg.selections === "object" ? uCfg.selections : {},
        templates: Array.isArray(uCfg.templates) ? uCfg.templates : [],
      };
    }
  }
  return { masterTemplates, presets, userCfg };
}

async function loadMasterAndUserProviders(pool, username) {
  let masterConfig = {};
  try {
    const [mRows] = await pool.query("SELECT meta_value FROM co_meta WHERE meta_key = 'master_config' LIMIT 1");
    if (Array.isArray(mRows) && mRows[0]?.meta_value) {
      masterConfig = typeof mRows[0].meta_value === "string" ? JSON.parse(mRows[0].meta_value) : mRows[0].meta_value;
    }
  } catch {}
  if (!masterConfig || !Array.isArray(masterConfig.aiProviders)) {
    const localMaster = path.join(rootDir, "master-config.json");
    if (fs.existsSync(localMaster)) {
      try {
        masterConfig = JSON.parse(fs.readFileSync(localMaster, "utf8"));
      } catch {}
    }
  }

  let userProviders = [];
  try {
    const [uRows] = await pool.query("SELECT providers FROM co_user_ai_config WHERE username = ? LIMIT 1", [username]);
    if (Array.isArray(uRows) && uRows[0]?.providers) {
      const raw = typeof uRows[0].providers === "string" ? JSON.parse(uRows[0].providers) : uRows[0].providers;
      if (Array.isArray(raw)) userProviders = raw;
    }
  } catch {}
  if (userProviders.length === 0) {
    const localUserProv = path.join(rootDir, "users", username, "ai-providers.json");
    if (fs.existsSync(localUserProv)) {
      try {
        const raw = JSON.parse(fs.readFileSync(localUserProv, "utf8"));
        if (Array.isArray(raw)) userProviders = raw;
      } catch {}
    }
  }
  return { masterConfig, userProviders };
}

function parseWorkerJsonLine(raw) {
  const lines = String(raw || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith("CAREER_OPS_AI_USAGE:")) continue;
    if (!lines[i].startsWith("{") || !lines[i].endsWith("}")) continue;
    try {
      return JSON.parse(lines[i]);
    } catch {}
  }
  return null;
}

async function sendFailedTailoredCvCallback(payload, errMsg) {
  if (!payload?.callbackUrl) return { skipped: true, ok: false, status: 0, preview: "" };
  let target = String(payload.callbackUrl);
  if (payload.callbackToken) {
    try {
      const u = new URL(target);
      if (!u.searchParams.has("callbackToken")) u.searchParams.set("callbackToken", String(payload.callbackToken));
      target = u.toString();
    } catch {}
  }
  const eventName = `${String(payload.jobType || "tailored_cv")}.failed`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(target, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(payload.callbackToken ? { "X-Callback-Token": String(payload.callbackToken) } : {}),
      },
      body: JSON.stringify({
        event: eventName,
        status: "failed",
        requestId: payload.requestId,
        ...(payload.callbackToken ? { callbackToken: payload.callbackToken } : {}),
        username: payload.username,
        error: errMsg,
        generatedAt: new Date().toISOString(),
      }),
      signal: controller.signal,
    });
    const text = await res.text().catch(() => "");
    return { skipped: false, ok: res.ok, status: res.status, preview: text.slice(0, 300) };
  } catch (err) {
    return { skipped: false, ok: false, status: 0, preview: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

async function processClaimedJob(pool, item) {
  const runId = randomUUID();
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  await pool.execute(
    `INSERT INTO co_job_runs (id, queue_id, job_id, username, worker_host, status, roles_found, attempt, started_at)
     VALUES (?, ?, ?, ?, ?, 'running', 0, ?, ?)`,
    [runId, item.id, item.job_id, item.username, WORKER_HOST, item.attempts, startedAt],
  );

  const userDir = path.join(rootDir, "users", item.username);
  fs.mkdirSync(userDir, { recursive: true });
  const childEnv = await loadUserEnv(pool, item.username);
  childEnv.CAREER_OPS_ROOT = userDir;

  let parsedPayload = null;
  try {
    parsedPayload = typeof item.payload === "string" ? JSON.parse(item.payload) : item.payload;
  } catch {}

  let res;
  if (String(item.job_id || "").startsWith("eval:")) {
    try {
      const { processEvalQueueItem } = await import("../web/scripts/portal-explorer-worker.mjs");
      const evalOut = await processEvalQueueItem(pool, item);
      res = { status: 0, stdout: JSON.stringify({ rolesFound: evalOut.internalStatus === "EVALUATED" ? 1 : 0, ...evalOut }), stderr: "" };
    } catch (err) {
      res = { status: 1, stdout: "", stderr: err instanceof Error ? err.message : String(err), error: err };
    }
  } else if (parsedPayload && (parsedPayload.jobType === "portal_explore" || parsedPayload.jobType === "vault_explore")) {
    try {
      const { runPortalExplorerCycle } = await import("../web/scripts/portal-explorer-worker.mjs");
      const exploreOut = await runPortalExplorerCycle(pool, { owner: item.username, limit: 25, ignoreSchedule: true });
      res = { status: 0, stdout: JSON.stringify({ rolesFound: exploreOut.explored || 0, ...exploreOut }), stderr: "" };
    } catch (err) {
      res = { status: 1, stdout: "", stderr: err instanceof Error ? err.message : String(err), error: err };
    }
  } else if (parsedPayload && parsedPayload.jobType === "api_acl_cleanup") {
    try {
      const stats = await runApiAclCleanup(pool, parsedPayload);
      const summary = `ACL cleanup selesai: ${stats.updated}/${stats.scanned} token diperbarui, ${stats.deactivated} dinonaktifkan.`;
      await appendWorkerTrafficLog(pool, {
        username: item.username,
        category: "WORKER",
        method: "JOB",
        path: "/api/admin/api-registry",
        status: 200,
        durationMs: Date.now() - startedMs,
        detail: summary,
      });
      res = { status: 0, stdout: JSON.stringify(stats), stderr: "" };
    } catch (err) {
      res = { status: 1, stdout: "", stderr: err instanceof Error ? err.message : String(err), error: err };
    }
  } else if (isPublicApiJob(parsedPayload)) {
    await hydrateUserWorkspace(pool, item, userDir);
    if (
      parsedPayload.jobType === "tailored_cv" ||
      ((parsedPayload.jobType === "tailored_cv_v2" || parsedPayload.jobType === "cover_letter") &&
        (parsedPayload.generatePdf === true || parsedPayload.generate_pdf === true)) ||
      (parsedPayload.jobType === "application_kit_v2" &&
        (parsedPayload.tailoredCv?.generatePdf || parsedPayload.coverLetter?.generatePdf))
    ) {
      await hydrateUserTemplatesFromU3(pool, item.username, userDir);
    }
    const [{ masterConfig, userProviders }, promptPipeline] = await Promise.all([
      loadMasterAndUserProviders(pool, item.username),
      loadPromptPipelineData(pool, item.username),
    ]);
    const tmpPayloadFile = path.join(os.tmpdir(), `cops-q-${item.id}.json`);
    fs.writeFileSync(
      tmpPayloadFile,
      JSON.stringify({ ...parsedPayload, masterConfig, userProviders, promptPipeline }),
      "utf8",
    );
    const workerScript =
      parsedPayload.jobType === "tailored_cv"
        ? path.join(rootDir, "web", "scripts", "tailored-cv-worker.mjs")
        : path.join(rootDir, "web", "scripts", "public-api-worker.mjs");
    try {
      res = spawnSync(process.execPath, [workerScript, "--payload", tmpPayloadFile], {
        cwd: userDir,
        env: childEnv,
        encoding: "utf8",
        timeout: 10 * 60 * 1000,
      });
    } finally {
      try { fs.rmSync(tmpPayloadFile, { force: true }); } catch {}
    }
  } else {
    let schedJob = null;
    try {
      const [sRows] = await pool.query(
        "SELECT * FROM co_scheduled_jobs WHERE id = ? AND username = ? LIMIT 1",
        [item.job_id, item.username],
      );
      if (Array.isArray(sRows) && sRows.length > 0) schedJob = sRows[0];
    } catch {}
    let parsedJob = null;
    try {
      const rawJson = schedJob?.payload || schedJob?.payload_json || schedJob?.data_json || schedJob?.job_json;
      if (rawJson) {
        parsedJob = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
      }
    } catch {}
    const schedEngine = String(schedJob?.engine || parsedJob?.engine || "full").toLowerCase();
    const customPortals = Array.isArray(parsedJob?.customPortals) ? parsedJob.customPortals : [];
    let schedFilters = parsedJob?.filters && typeof parsedJob.filters === "object" ? parsedJob.filters : {};
    if (schedJob?.filters_json) {
      try { schedFilters = typeof schedJob.filters_json === "string" ? JSON.parse(schedJob.filters_json) : schedJob.filters_json; } catch {}
    }
    const titleKw = Array.isArray(schedFilters?.positive) ? schedFilters.positive : [];
    const locKw = Array.isArray(schedFilters?.allow) ? schedFilters.allow : [];

    if (schedEngine === "vault" || schedEngine === "hybrid") {
      try {
        const { runPortalExplorerCycle, scanCustomPortalUrls } = await import("../web/scripts/portal-explorer-worker.mjs");
        const vaultOut = await runPortalExplorerCycle(pool, { owner: item.username, limit: 25, ignoreSchedule: true });
        const customOut = customPortals.length > 0
          ? await scanCustomPortalUrls(pool, { owner: item.username, urls: customPortals, titleKeywords: titleKw, locationKeywords: locKw })
          : { found: 0, queued: 0 };
        let atsFound = 0;
        let atsError = null;
        if (schedEngine === "hybrid") {
          await hydrateUserWorkspace(pool, item, userDir);
          const runner = path.join(rootDir, "web", "scripts", "scheduled-jobs-runner.mjs");
          const atsRes = spawnSync(process.execPath, [runner, "--job", item.job_id], {
            cwd: userDir,
            env: childEnv,
            encoding: "utf8",
            timeout: 25 * 60 * 1000,
          });
          await pushUpdatedUserFiles(pool, item.username, userDir, startedMs - 1000);
          if (atsRes.status === 0) {
            try { atsFound = Number(JSON.parse((atsRes.stdout || "").trim()).rolesFound || 0); } catch {}
          } else {
            atsError = String(atsRes.stderr || atsRes.stdout || "").trim().slice(0, 300) || `exit ${atsRes.status}`;
          }
        }
        const totalFound = Number(vaultOut.explored || 0) + Number(customOut.queued || 0) + atsFound;
        res = {
          status: 0,
          stdout: JSON.stringify({ rolesFound: totalFound, vault: vaultOut, custom: customOut, atsFound, atsError }),
          stderr: atsError ? `[hybrid ats warning] ${atsError}` : "",
        };
      } catch (err) {
        res = { status: 1, stdout: "", stderr: err instanceof Error ? err.message : String(err), error: err };
      }
    } else {
      await hydrateUserWorkspace(pool, item, userDir);
      const runner = path.join(rootDir, "web", "scripts", "scheduled-jobs-runner.mjs");
      res = spawnSync(process.execPath, [runner, "--job", item.job_id], {
        cwd: userDir,
        env: childEnv,
        encoding: "utf8",
        timeout: 25 * 60 * 1000,
      });
      await pushUpdatedUserFiles(pool, item.username, userDir, startedMs - 1000);
    }
  }

  const durationMs = Date.now() - startedMs;
  const finishedAt = new Date().toISOString();
  const stdoutTail = (res.stdout || "").slice(-16000);
  const stderrTail = (res.stderr || "").slice(-2000);

  if (res.status === 0) {
    let rolesFound = 0;
    let parsedOut = null;
    try {
      parsedOut = JSON.parse((res.stdout || "").trim());
      if (Number.isFinite(Number(parsedOut.rolesFound))) rolesFound = Number(parsedOut.rolesFound);
    } catch {}
    const extractStderrUsage = (stderrText) => {
      const lines = String(stderrText || "").split(/\r?\n/);
      for (let i = lines.length - 1; i >= 0; i--) {
        if (lines[i].startsWith("CAREER_OPS_AI_USAGE:")) {
          try { return JSON.parse(lines[i].slice("CAREER_OPS_AI_USAGE:".length)); } catch {}
        }
      }
      return null;
    };
    const persistAiUsage = async (u) => {
      if (!u || Number(u.requests || 0) <= 0) return;
      const uname = String(item.username || "").trim().toLowerCase();
      const nowIso = new Date().toISOString();
      try {
        await pool.execute(
          `INSERT INTO co_ai_usage (username, total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, last_provider, last_model, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             total_tokens = total_tokens + VALUES(total_tokens),
             input_tokens = input_tokens + VALUES(input_tokens),
             output_tokens = output_tokens + VALUES(output_tokens),
             total_usd = total_usd + VALUES(total_usd),
             total_idr = total_idr + VALUES(total_idr),
             requests = requests + VALUES(requests),
             last_provider = VALUES(last_provider),
             last_model = VALUES(last_model),
             updated_at = VALUES(updated_at)`,
          [
            uname,
            Number(u.totalTokens || 0),
            Number(u.inputTokens || 0),
            Number(u.outputTokens || 0),
            Number(u.costUsd || 0),
            Number(u.costIdr || 0),
            Number(u.requests || 0),
            String(u.lastProvider || ""),
            String(u.lastModel || ""),
            nowIso,
          ],
        );
        const models = Array.isArray(u.byModel) && u.byModel.length > 0
          ? u.byModel
          : [{
              provider: u.lastProvider || "unknown",
              model: u.lastModel || "unknown",
              totalTokens: u.totalTokens || 0,
              inputTokens: u.inputTokens || 0,
              outputTokens: u.outputTokens || 0,
              costUsd: u.costUsd || 0,
              costIdr: u.costIdr || 0,
              requests: u.requests || 1,
              costSource: "estimated",
            }];
        for (const m of models) {
          await pool.execute(
            `INSERT INTO co_ai_usage_models (username, provider, model, total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, cost_source, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               total_tokens = total_tokens + VALUES(total_tokens),
               input_tokens = input_tokens + VALUES(input_tokens),
               output_tokens = output_tokens + VALUES(output_tokens),
               total_usd = total_usd + VALUES(total_usd),
               total_idr = total_idr + VALUES(total_idr),
               requests = requests + VALUES(requests),
               cost_source = VALUES(cost_source),
               updated_at = VALUES(updated_at)`,
            [
              uname,
              String(m.provider || "unknown"),
              String(m.model || "unknown"),
              Number(m.totalTokens || 0),
              Number(m.inputTokens || 0),
              Number(m.outputTokens || 0),
              Number(m.costUsd || 0),
              Number(m.costIdr || 0),
              Number(m.requests || 1),
              String(m.costSource || "estimated"),
              nowIso,
            ],
          );
        }
      } catch {}
    };
    await persistAiUsage((parsedOut && parsedOut.aiUsage) || extractStderrUsage(res.stderr));
    await pool.execute(
      "UPDATE co_job_runs SET status = 'success', roles_found = ?, duration_ms = ?, stdout_tail = ?, finished_at = ? WHERE id = ?",
      [rolesFound, durationMs, stdoutTail, finishedAt, runId],
    );
    await pool.execute(
      "UPDATE co_job_queue SET status = 'completed', finished_at = ?, last_error = NULL WHERE id = ?",
      [Date.now(), item.id],
    );
    if (parsedPayload && parsedPayload.jobType === "tailored_cv") {
      await appendWorkerTrafficLog(pool, {
        username: item.username,
        category: "WORKER",
        method: "JOB",
        path: "/api/v1/tailored-cv",
        status: 200,
        durationMs,
        detail: `Queue tailored_cv selesai (${parsedOut?.company || "-"} / ${parsedOut?.role || "-"})`,
      });
      if (parsedOut?.callbackUrl) {
        const cbOk = Boolean(parsedOut.callbackOk);
        const cbStatus = Number(parsedOut.callbackStatus || (cbOk ? 200 : 502));
        await appendWorkerTrafficLog(pool, {
          username: item.username,
          ip: "outbound",
          category: "CALLBACK",
          method: "POST",
          path: parsedOut.callbackUrl,
          status: cbStatus,
          detail: `Worker callback ${cbOk ? "berhasil" : "gagal"} (${parsedOut.callbackStatus ?? parsedOut.callbackError ?? "unknown"})`,
        });
        if (!cbOk) {
          await recordWorkerErrorLog(pool, {
            requestId: parsedPayload?.requestId || item.id,
            username: item.username,
            ip: "outbound",
            source: "webhook",
            method: "POST",
            path: parsedOut.callbackUrl,
            status: cbStatus,
            error: new Error(`Callback tailored_cv gagal (${cbStatus}): ${String(parsedOut.callbackError || "").slice(0, 300)}`),
            context: {
              queueId: item.id,
              jobId: item.job_id,
              jobType: parsedPayload.jobType,
              attempt: item.attempts,
              maxAttempts: item.max_attempts,
              workerHost: WORKER_HOST,
            },
          });
        }
      }
    } else if (parsedPayload?.jobType === "scheduled_scan_webhook") {
      const { pathToFileURL } = await import("node:url");
      const whMod = await import(pathToFileURL(path.join(rootDir, "lib", "webhooks", "webhook-delivery.mjs")).href);
      const cbTransport = await import(pathToFileURL(path.join(rootDir, "lib", "webhooks", "callback-transport.mjs")).href);
      const callbackUrl = String(parsedPayload.callbackUrl || "");
      const redactedUrl = cbTransport.redactCallbackUrl(callbackUrl);
      const plainToken = parsedPayload.callbackTokenEncrypted
        ? whMod.decryptCallbackToken(String(parsedPayload.callbackTokenEncrypted))
        : String(parsedPayload.callbackToken || "");
      const event = {
        eventId: String(parsedPayload.eventId || item.id),
        eventType: String(parsedPayload.eventType || "scheduled_scan.jobs_matched"),
        payload: parsedPayload.payload && typeof parsedPayload.payload === "object" ? parsedPayload.payload : {},
      };
      const whRes = await whMod.deliverWebhookWithPolicy({
        callbackUrl,
        callbackToken: plainToken || undefined,
        event,
        attempt: Number(item.attempts || 1),
      });
      await appendWorkerTrafficLog(pool, {
        username: item.username,
        ip: "outbound",
        category: "CALLBACK",
        method: "POST",
        path: redactedUrl,
        status: Number(whRes.status || (whRes.ok ? 200 : 502)),
        durationMs,
        detail: `scheduled_scan_webhook ${whRes.ok ? "berhasil" : "gagal"} (${whRes.status}) event=${event.eventId}`,
      });
      if (!whRes.ok) {
        await recordWorkerErrorLog(pool, {
          requestId: parsedPayload?.traceId || event.eventId,
          username: item.username,
          ip: "outbound",
          source: "scheduled-scan-webhook",
          method: "POST",
          path: redactedUrl,
          status: Number(whRes.status || 502),
          error: new Error(whRes.error || `scheduled_scan_webhook failed (HTTP ${whRes.status})`),
        });
      }
    } else if (isPublicApiJob(parsedPayload)) {
      const apiPath = publicApiPathForJobType(parsedPayload.jobType);
      const warnSuffix = Number(parsedOut?.warningsCount || 0) > 0 ? `, ${parsedOut.warningsCount} warning` : "";
      await appendWorkerTrafficLog(pool, {
        username: item.username,
        category: "WORKER",
        method: "JOB",
        path: apiPath,
        status: 200,
        durationMs,
        detail: `Queue ${parsedPayload.jobType} selesai${warnSuffix}`,
      });
      if (parsedPayload.callbackUrl && parsedOut?.callback) {
        const cbOk = Boolean(parsedOut.callback.ok);
        const cbStatus = Number(parsedOut.callback.status || (cbOk ? 200 : 502));
        const cbPreview = String(parsedOut.callback.preview || "").slice(0, 300);
        await appendWorkerTrafficLog(pool, {
          username: item.username,
          ip: "outbound",
          category: "CALLBACK",
          method: "POST",
          path: parsedPayload.callbackUrl,
          status: cbStatus,
          detail: `Worker callback ${cbOk ? "berhasil" : "gagal"} (${cbStatus})${!cbOk && cbPreview ? `: ${cbPreview.slice(0, 120)}` : ""}`,
        });
        if (!cbOk) {
          await recordWorkerErrorLog(pool, {
            requestId: parsedPayload?.requestId || item.id,
            username: item.username,
            ip: "outbound",
            source: "webhook",
            method: "POST",
            path: parsedPayload.callbackUrl,
            status: cbStatus,
            error: new Error(`Callback ${parsedPayload.jobType} gagal (${cbStatus})${cbPreview ? `: ${cbPreview}` : ""}`),
            context: {
              queueId: item.id,
              jobId: item.job_id,
              jobType: parsedPayload.jobType,
              attempt: item.attempts,
              maxAttempts: item.max_attempts,
              workerHost: WORKER_HOST,
            },
          });
        }
      }
    } else {
      const bsErrors = Number(parsedOut?.batchStats?.errors || 0);
      const bsBoardsFailed = Number(parsedOut?.batchStats?.boardsFailed || 0);
      const whFailed = Number(parsedOut?.webhookStats?.eventsFailed || 0);
      const hasPartialErrors = bsErrors > 0 || bsBoardsFailed > 0;
      await appendWorkerTrafficLog(pool, {
        username: item.username,
        category: "WORKER",
        method: "JOB",
        path: `/jobs/${item.job_id}`,
        status: hasPartialErrors ? 207 : 200,
        durationMs,
        detail: `Scheduled job selesai (${rolesFound} role ditemukan${hasPartialErrors ? `, errors=${bsErrors}, boardsFailed=${bsBoardsFailed}` : ""}${whFailed > 0 ? `, webhookFailed=${whFailed}` : ""})`,
      });
      if (hasPartialErrors) {
        await recordWorkerErrorLog(pool, {
          requestId: parsedOut?.breakdownRunId || runId || item.id,
          username: item.username,
          source: "scheduled-scan",
          method: "JOB",
          path: `/jobs/${item.job_id}`,
          status: 207,
          error: new Error(
            `Scheduled scan partial error (errors=${bsErrors}, boardsFailed=${bsBoardsFailed}): ${String(parsedOut?.message || "").slice(0, 300)}`,
          ),
          context: {
            queueId: item.id,
            runId,
            jobId: item.job_id,
            breakdownRunId: parsedOut?.breakdownRunId || null,
            batchStats: parsedOut?.batchStats || null,
            scannedPortals: Array.isArray(parsedOut?.scannedPortals) ? parsedOut.scannedPortals : [],
            attempt: item.attempts,
            maxAttempts: item.max_attempts,
            workerHost: WORKER_HOST,
          },
        });
      }
      if (whFailed > 0) {
        await recordWorkerErrorLog(pool, {
          requestId: parsedOut?.breakdownRunId || runId || item.id,
          username: item.username,
          ip: "outbound",
          source: "scheduled-scan-webhook",
          method: "POST",
          path: `/jobs/${item.job_id}`,
          status: 502,
          error: new Error(
            `Scheduled scan webhook gagal (${whFailed} event): ${String(parsedOut?.webhookStats?.lastError || "unknown").slice(0, 300)}`,
          ),
          context: {
            queueId: item.id,
            runId,
            jobId: item.job_id,
            webhookStats: parsedOut?.webhookStats || null,
            workerHost: WORKER_HOST,
          },
        });
      }
    }
    console.log(`[queue-worker] Completed ${item.job_id} (${item.username}) in ${durationMs}ms`);
    return;
  }

  const errLines = String(res.stderr || "").split(/\r?\n/);
  for (let i = errLines.length - 1; i >= 0; i--) {
    if (errLines[i].startsWith("CAREER_OPS_AI_USAGE:")) {
      try {
        const u = JSON.parse(errLines[i].slice("CAREER_OPS_AI_USAGE:".length));
        if (u && Number(u.requests || 0) > 0) {
          const uname = String(item.username || "").trim().toLowerCase();
          const nowIso = new Date().toISOString();
          await pool.execute(
            `INSERT INTO co_ai_usage (username, total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, last_provider, last_model, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               total_tokens = total_tokens + VALUES(total_tokens),
               input_tokens = input_tokens + VALUES(input_tokens),
               output_tokens = output_tokens + VALUES(output_tokens),
               total_usd = total_usd + VALUES(total_usd),
               total_idr = total_idr + VALUES(total_idr),
               requests = requests + VALUES(requests),
               last_provider = VALUES(last_provider),
               last_model = VALUES(last_model),
               updated_at = VALUES(updated_at)`,
            [uname, Number(u.totalTokens || 0), Number(u.inputTokens || 0), Number(u.outputTokens || 0), Number(u.costUsd || 0), Number(u.costIdr || 0), Number(u.requests || 0), String(u.lastProvider || ""), String(u.lastModel || ""), nowIso],
          );
          for (const m of (Array.isArray(u.byModel) ? u.byModel : [])) {
            await pool.execute(
              `INSERT INTO co_ai_usage_models (username, provider, model, total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, cost_source, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON DUPLICATE KEY UPDATE
                 total_tokens = total_tokens + VALUES(total_tokens),
                 input_tokens = input_tokens + VALUES(input_tokens),
                 output_tokens = output_tokens + VALUES(output_tokens),
                 total_usd = total_usd + VALUES(total_usd),
                 total_idr = total_idr + VALUES(total_idr),
                 requests = requests + VALUES(requests),
                 cost_source = VALUES(cost_source),
                 updated_at = VALUES(updated_at)`,
              [uname, String(m.provider || "unknown"), String(m.model || "unknown"), Number(m.totalTokens || 0), Number(m.inputTokens || 0), Number(m.outputTokens || 0), Number(m.costUsd || 0), Number(m.costIdr || 0), Number(m.requests || 1), String(m.costSource || "estimated"), nowIso],
            );
          }
        }
      } catch {}
      break;
    }
  }
  const parsedErr = parseWorkerJsonLine(res.stderr);
  const errMsg = parsedErr?.error || stderrTail || res.error?.message || `Exit code ${res.status}`;
  const isCallbackFailure =
    parsedErr?.status === "callback_failed" ||
    /^Callback delivery failed\b/i.test(String(errMsg || ""));
  const cbHttpStatus = Number(parsedErr?.callback?.status || 0);
  const cbPreview = String(parsedErr?.callback?.preview || "").slice(0, 300);

  await pool.execute(
    "UPDATE co_job_runs SET status = 'failed', duration_ms = ?, stdout_tail = ?, error_message = ?, finished_at = ? WHERE id = ?",
    [durationMs, stdoutTail, String(errMsg).slice(0, 2000), finishedAt, runId],
  );

  if (item.attempts < item.max_attempts) {
    const backoffMs = item.attempts * 60_000;
    await pool.execute(
      "UPDATE co_job_queue SET status = 'pending', available_at = ?, last_error = ?, reserved_at = NULL WHERE id = ?",
      [Date.now() + backoffMs, String(errMsg).slice(0, 2000), item.id],
    );
    console.warn(`[queue-worker] Requeued ${item.job_id} (attempt ${item.attempts}/${item.max_attempts})`);
  } else {
    if (isPublicApiJob(parsedPayload)) {
      if (!isCallbackFailure) {
        const failCb = await sendFailedTailoredCvCallback(parsedPayload, String(errMsg).slice(0, 2000));
        if (parsedPayload.callbackUrl && !failCb.skipped) {
          await appendWorkerTrafficLog(pool, {
            username: item.username,
            ip: "outbound",
            category: "CALLBACK",
            method: "POST",
            path: parsedPayload.callbackUrl,
            status: Number(failCb.status || (failCb.ok ? 200 : 502)),
            detail: `Worker failed callback ${failCb.ok ? "berhasil" : "gagal"} (${failCb.status || 0})${!failCb.ok && failCb.preview ? `: ${failCb.preview.slice(0, 120)}` : ""}`,
          });
          if (!failCb.ok) {
            await recordWorkerErrorLog(pool, {
              requestId: parsedPayload?.requestId || item.id,
              username: item.username,
              ip: "outbound",
              source: "webhook",
              method: "POST",
              path: parsedPayload.callbackUrl,
              status: Number(failCb.status || 502),
              error: new Error(`Failed callback ${parsedPayload.jobType} gagal (${failCb.status || 0})${failCb.preview ? `: ${failCb.preview}` : ""}`),
              context: {
                queueId: item.id,
                jobId: item.job_id,
                jobType: parsedPayload.jobType,
                attempt: item.attempts,
                maxAttempts: item.max_attempts,
                workerHost: WORKER_HOST,
              },
            });
          }
        }
      }
      await appendWorkerTrafficLog(pool, {
        username: item.username,
        category: "WORKER",
        method: "JOB",
        path: publicApiPathForJobType(parsedPayload.jobType),
        status: isCallbackFailure && cbHttpStatus > 0 ? cbHttpStatus : 500,
        durationMs,
        detail: `Queue ${parsedPayload.jobType} ${isCallbackFailure ? "callback gagal" : "gagal"}: ${String(errMsg).slice(0, 220)}`,
      });
    } else {
      await appendWorkerTrafficLog(pool, {
        username: item.username,
        category: "WORKER",
        method: "JOB",
        path: `/jobs/${item.job_id}`,
        status: 500,
        durationMs,
        detail: `Scheduled job gagal: ${String(errMsg).slice(0, 220)}`,
      });
    }
    await pool.execute(
      "UPDATE co_job_queue SET status = 'failed', finished_at = ?, last_error = ? WHERE id = ?",
      [Date.now(), String(errMsg).slice(0, 2000), item.id],
    );
    console.error(`[queue-worker] Failed ${item.job_id}: ${String(errMsg).slice(0, 200)}`);
  }

  if (isCallbackFailure && parsedPayload?.callbackUrl) {
    await appendWorkerTrafficLog(pool, {
      username: item.username,
      ip: "outbound",
      category: "CALLBACK",
      method: "POST",
      path: parsedPayload.callbackUrl,
      status: cbHttpStatus || 502,
      detail: `Worker callback gagal (${cbHttpStatus || "err"})${cbPreview ? `: ${cbPreview.slice(0, 120)}` : ""}`,
    });
    await recordWorkerErrorLog(pool, {
      requestId: parsedPayload?.requestId || item.id,
      username: item.username,
      ip: "outbound",
      source: "webhook",
      method: "POST",
      path: parsedPayload.callbackUrl,
      status: cbHttpStatus || 502,
      error: new Error(String(errMsg)),
      context: {
        queueId: item.id,
        jobId: item.job_id,
        jobType: parsedPayload.jobType,
        callbackStatus: cbHttpStatus || null,
        callbackPreview: cbPreview || null,
        attempt: item.attempts,
        maxAttempts: item.max_attempts,
        workerHost: WORKER_HOST,
      },
    });
  } else {
    await recordWorkerErrorLog(pool, {
      requestId: parsedPayload?.requestId || item.id,
      username: item.username,
      source: "worker",
      method: "JOB",
      path: isPublicApiJob(parsedPayload) ? publicApiPathForJobType(parsedPayload.jobType) : `/jobs/${item.job_id}`,
      status: 500,
      error: res.error || new Error(String(errMsg)),
      context: {
        queueId: item.id,
        jobId: item.job_id,
        ...(parsedPayload?.jobType ? { jobType: parsedPayload.jobType } : {}),
        attempt: item.attempts,
        maxAttempts: item.max_attempts,
        workerHost: WORKER_HOST,
      },
    });
  }
}

async function runCycle(pool) {
  try {
    await flushWorkerSpoolIncremental(pool, 25);
    await recoverStaleProcessing(pool);
    await enqueueDueJobs(pool);
    while (true) {
      const item = await claimNextJob(pool);
      if (!item) break;
      await processClaimedJob(pool, item);
    }
    await recordSchedulerHeartbeat(pool, "ok", null);
  } catch (err) {
    await recordSchedulerHeartbeat(pool, "error", err?.message || String(err));
    await recordWorkerErrorLog(pool, {
      username: "system",
      source: "worker",
      method: "CYCLE",
      path: "/worker/cycle",
      status: 500,
      error: err,
      context: { workerHost: WORKER_HOST },
    });
    throw err;
  }
}

async function main() {
  loadEnvMysql();
  const once = process.argv.includes("--once");
  const pool = mysql.createPool({ ...buildConnOptions(), connectionLimit: 3 });
  try {
    await ensureWorkerTables(pool);
    if (once) {
      await runCycle(pool);
      return;
    }
    console.log(`[queue-worker] Started on ${WORKER_HOST} (poll ${POLL_MS}ms)`);
    while (true) {
      try {
        await runCycle(pool);
      } catch (err) {
        console.error("[queue-worker] Cycle error:", err?.message || err);
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  } finally {
    if (once) await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
