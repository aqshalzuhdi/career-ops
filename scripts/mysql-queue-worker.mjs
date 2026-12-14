import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const rootDir = path.resolve(import.meta.dirname, "..");
const requireFromWeb = createRequire(path.join(rootDir, "web", "package.json"));
const mysql = requireFromWeb("mysql2/promise");

const STALE_PROCESSING_MS = 30 * 60 * 1000;
const POLL_MS = 10_000;
const WORKER_HOST = os.hostname();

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
  const runner = path.join(rootDir, "web", "scripts", "scheduled-jobs-runner.mjs");
  const childEnv = await loadUserEnv(pool, item.username);
  childEnv.CAREER_OPS_ROOT = userDir;

  const res = spawnSync(process.execPath, [runner, "--job", item.job_id], {
    cwd: userDir,
    env: childEnv,
    encoding: "utf8",
    timeout: 25 * 60 * 1000,
  });

  const durationMs = Date.now() - startedMs;
  const finishedAt = new Date().toISOString();
  const stdoutTail = (res.stdout || "").slice(-16000);
  const stderrTail = (res.stderr || "").slice(-2000);

  if (res.status === 0) {
    let rolesFound = 0;
    try {
      const parsed = JSON.parse((res.stdout || "").trim());
      if (Number.isFinite(Number(parsed.rolesFound))) rolesFound = Number(parsed.rolesFound);
    } catch {}
    await pool.execute(
      "UPDATE co_job_runs SET status = 'success', roles_found = ?, duration_ms = ?, stdout_tail = ?, finished_at = ? WHERE id = ?",
      [rolesFound, durationMs, stdoutTail, finishedAt, runId],
    );
    await pool.execute(
      "UPDATE co_job_queue SET status = 'completed', finished_at = ?, last_error = NULL WHERE id = ?",
      [Date.now(), item.id],
    );
    console.log(`[queue-worker] Completed ${item.job_id} (${item.username}) in ${durationMs}ms`);
    return;
  }

  const errMsg = stderrTail || res.error?.message || `Exit code ${res.status}`;
  await pool.execute(
    "UPDATE co_job_runs SET status = 'failed', duration_ms = ?, stdout_tail = ?, error_message = ?, finished_at = ? WHERE id = ?",
    [durationMs, stdoutTail, errMsg.slice(0, 2000), finishedAt, runId],
  );

  if (item.attempts < item.max_attempts) {
    const backoffMs = item.attempts * 60_000;
    await pool.execute(
      "UPDATE co_job_queue SET status = 'pending', available_at = ?, last_error = ?, reserved_at = NULL WHERE id = ?",
      [Date.now() + backoffMs, errMsg.slice(0, 2000), item.id],
    );
    console.warn(`[queue-worker] Requeued ${item.job_id} (attempt ${item.attempts}/${item.max_attempts})`);
  } else {
    await pool.execute(
      "UPDATE co_job_queue SET status = 'failed', finished_at = ?, last_error = ? WHERE id = ?",
      [Date.now(), errMsg.slice(0, 2000), item.id],
    );
    console.error(`[queue-worker] Failed ${item.job_id}: ${errMsg.slice(0, 200)}`);
  }
}

async function runCycle(pool) {
  await recoverStaleProcessing(pool);
  await enqueueDueJobs(pool);
  while (true) {
    const item = await claimNextJob(pool);
    if (!item) break;
    await processClaimedJob(pool, item);
  }
}

async function main() {
  loadEnvMysql();
  const once = process.argv.includes("--once");
  const pool = mysql.createPool({ ...buildConnOptions(), connectionLimit: 3 });
  try {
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
