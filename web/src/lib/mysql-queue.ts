import { randomUUID } from "node:crypto";
import os from "node:os";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";

export type QueueStatus = "pending" | "processing" | "failed" | "completed";

export type MysqlQueueItem = {
  id: string;
  jobId: string;
  username: string;
  status: QueueStatus;
  attempts: number;
  maxAttempts: number;
  workerHost: string | null;
  lastError: string | null;
  availableAt: number;
  reservedAt: number | null;
  finishedAt: number | null;
  createdAt: string;
};

export type MysqlJobRunLog = {
  id: string;
  queueId: string | null;
  jobId: string;
  username: string;
  workerHost: string;
  status: string;
  rolesFound: number;
  attempt: number;
  durationMs: number | null;
  stdoutTail: string | null;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export async function syncScheduledJobToMysql(username: string, job: Record<string, unknown>): Promise<void> {
  if (!isMysqlEnabled()) return;
  const target = username.trim().toLowerCase();
  const id = String(job.id || "");
  if (!target || !id) return;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.execute(
    `INSERT INTO co_scheduled_jobs (id, username, name, engine, status, every_val, unit, timezone, start_at, next_run_at, last_run_at, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       name = VALUES(name),
       engine = VALUES(engine),
       status = VALUES(status),
       every_val = VALUES(every_val),
       unit = VALUES(unit),
       timezone = VALUES(timezone),
       start_at = VALUES(start_at),
       next_run_at = VALUES(next_run_at),
       last_run_at = VALUES(last_run_at),
       payload = VALUES(payload)`,
    [
      id,
      target,
      String(job.name || "Scheduled scan").slice(0, 120),
      String(job.engine || "full").slice(0, 32),
      String(job.status || "active").slice(0, 32),
      Number(job.every || 1),
      String(job.unit || "hours").slice(0, 16),
      String(job.timezone || "UTC").slice(0, 80),
      String(job.startAt || new Date().toISOString()),
      job.nextRunAt ? String(job.nextRunAt) : null,
      job.lastRunAt ? String(job.lastRunAt) : null,
      JSON.stringify(job),
    ],
  );
}

export async function enqueueJobToMysql(username: string, job: Record<string, unknown>): Promise<string | null> {
  if (!isMysqlEnabled()) return null;
  const target = username.trim().toLowerCase();
  const jobId = String(job.id || "");
  if (!target || !jobId) return null;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [existing] = await pool.query(
    "SELECT id FROM co_job_queue WHERE job_id = ? AND status IN ('pending', 'processing') LIMIT 1",
    [jobId],
  );
  if (Array.isArray(existing) && existing.length > 0) {
    return String((existing[0] as Record<string, unknown>).id);
  }
  const queueId = randomUUID();
  await pool.execute(
    `INSERT INTO co_job_queue (id, job_id, username, status, attempts, max_attempts, payload, available_at)
     VALUES (?, ?, ?, 'pending', 0, 3, ?, ?)`,
    [queueId, jobId, target, JSON.stringify(job), Date.now()],
  );
  return queueId;
}

export async function recordDirectJobRun(params: {
  username: string;
  jobId: string;
  status: "running" | "success" | "failed";
  rolesFound?: number;
  durationMs?: number;
  stdoutTail?: string;
  errorMessage?: string;
  runId?: string;
  startedAt?: string;
}): Promise<string> {
  const runId = params.runId || randomUUID();
  if (!isMysqlEnabled()) return runId;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const startedAt = params.startedAt || new Date().toISOString();
  const finishedAt = params.status === "running" ? null : new Date().toISOString();
  await pool.execute(
    `INSERT INTO co_job_runs (id, queue_id, job_id, username, worker_host, status, roles_found, attempt, duration_ms, stdout_tail, error_message, started_at, finished_at)
     VALUES (?, NULL, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       status = VALUES(status),
       roles_found = VALUES(roles_found),
       duration_ms = VALUES(duration_ms),
       stdout_tail = VALUES(stdout_tail),
       error_message = VALUES(error_message),
       finished_at = VALUES(finished_at)`,
    [
      runId,
      params.jobId,
      params.username.trim().toLowerCase(),
      os.hostname(),
      params.status,
      params.rolesFound ?? 0,
      params.durationMs ?? null,
      params.stdoutTail ? params.stdoutTail.slice(-16000) : null,
      params.errorMessage ? params.errorMessage.slice(0, 2000) : null,
      startedAt,
      finishedAt,
    ],
  );
  return runId;
}

export async function listMysqlQueueAndRuns(
  username: string,
  canManageAll: boolean,
  limit = 40,
): Promise<{ queue: MysqlQueueItem[]; runs: MysqlJobRunLog[] }> {
  if (!isMysqlEnabled()) return { queue: [], runs: [] };
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const target = username.trim().toLowerCase();
  const safeLimit = Math.max(1, Math.min(100, limit));

  const [qRows] = canManageAll
    ? await pool.query(`SELECT * FROM co_job_queue ORDER BY created_at DESC LIMIT ${safeLimit}`)
    : await pool.query(`SELECT * FROM co_job_queue WHERE username = ? ORDER BY created_at DESC LIMIT ${safeLimit}`, [target]);

  const [rRows] = canManageAll
    ? await pool.query(`SELECT * FROM co_job_runs ORDER BY started_at DESC LIMIT ${safeLimit}`)
    : await pool.query(`SELECT * FROM co_job_runs WHERE username = ? ORDER BY started_at DESC LIMIT ${safeLimit}`, [target]);

  const queue: MysqlQueueItem[] = Array.isArray(qRows)
    ? (qRows as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id || ""),
        jobId: String(r.job_id || ""),
        username: String(r.username || ""),
        status: (String(r.status || "pending") as QueueStatus),
        attempts: Number(r.attempts || 0),
        maxAttempts: Number(r.max_attempts || 3),
        workerHost: r.worker_host ? String(r.worker_host) : null,
        lastError: r.last_error ? String(r.last_error) : null,
        availableAt: Number(r.available_at || 0),
        reservedAt: r.reserved_at !== null && r.reserved_at !== undefined ? Number(r.reserved_at) : null,
        finishedAt: r.finished_at !== null && r.finished_at !== undefined ? Number(r.finished_at) : null,
        createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : "",
      }))
    : [];

  const runs: MysqlJobRunLog[] = Array.isArray(rRows)
    ? (rRows as Array<Record<string, unknown>>).map((r) => ({
        id: String(r.id || ""),
        queueId: r.queue_id ? String(r.queue_id) : null,
        jobId: String(r.job_id || ""),
        username: String(r.username || ""),
        workerHost: String(r.worker_host || ""),
        status: String(r.status || "running"),
        rolesFound: Number(r.roles_found || 0),
        attempt: Number(r.attempt || 1),
        durationMs: r.duration_ms !== null && r.duration_ms !== undefined ? Number(r.duration_ms) : null,
        stdoutTail: r.stdout_tail ? String(r.stdout_tail) : null,
        errorMessage: r.error_message ? String(r.error_message) : null,
        startedAt: String(r.started_at || ""),
        finishedAt: r.finished_at ? String(r.finished_at) : null,
      }))
    : [];

  return { queue, runs };
}

export async function retryFailedQueueJob(username: string, queueId: string, canManageAll: boolean): Promise<boolean> {
  if (!isMysqlEnabled()) return false;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const target = username.trim().toLowerCase();
  const [res] = canManageAll
    ? await pool.execute(
        "UPDATE co_job_queue SET status = 'pending', attempts = 0, last_error = NULL, reserved_at = NULL, finished_at = NULL, available_at = ? WHERE id = ?",
        [Date.now(), queueId],
      )
    : await pool.execute(
        "UPDATE co_job_queue SET status = 'pending', attempts = 0, last_error = NULL, reserved_at = NULL, finished_at = NULL, available_at = ? WHERE id = ? AND username = ?",
        [Date.now(), queueId, target],
      );
  return Number((res as { affectedRows?: number }).affectedRows || 0) > 0;
}

export async function deleteQueueJob(username: string, queueId: string, canManageAll: boolean): Promise<boolean> {
  if (!isMysqlEnabled()) return false;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const target = username.trim().toLowerCase();
  const [res] = canManageAll
    ? await pool.execute("DELETE FROM co_job_queue WHERE id = ?", [queueId])
    : await pool.execute("DELETE FROM co_job_queue WHERE id = ? AND username = ?", [queueId, target]);
  return Number((res as { affectedRows?: number }).affectedRows || 0) > 0;
}
