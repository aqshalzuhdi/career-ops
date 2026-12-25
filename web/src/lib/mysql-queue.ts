import { randomUUID } from "node:crypto";
import os from "node:os";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";

export type QueueStatus = "pending" | "processing" | "failed" | "completed";

export type MysqlQueuePayloadSummary = {
  name: string | null;
  engine: string | null;
  portalMode: string | null;
  portalCount: number | null;
  positiveKeywords: string[];
  webhookEnabled: boolean;
  webhookUrl: string | null;
  webhookDeliveryMode: string | null;
  tokenConfigured: boolean;
};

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
  payloadSummary: MysqlQueuePayloadSummary | null;
};

function redactWebhookUrlForUi(raw: unknown): string | null {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.searchParams.has("callbackToken")) {
      u.searchParams.set("callbackToken", "[REDACTED]");
    }
    for (const key of Array.from(u.searchParams.keys())) {
      if (/token|secret|key|auth|password/i.test(key)) {
        u.searchParams.set(key, "[REDACTED]");
      }
    }
    return u.toString();
  } catch {
    return s.replace(/(callbackToken|token|secret|key)=[^&]+/gi, "$1=[REDACTED]");
  }
}

export function summarizeQueuePayload(raw: unknown): MysqlQueuePayloadSummary | null {
  let obj: Record<string, unknown> | null = null;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  } else if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  if (!obj) return null;
  const sel = (obj.portalSelection && typeof obj.portalSelection === "object" ? obj.portalSelection : null) as Record<string, unknown> | null;
  const portalIds = sel && Array.isArray(sel.portalIds) ? sel.portalIds : null;
  const filters = (obj.filters && typeof obj.filters === "object" ? obj.filters : null) as Record<string, unknown> | null;
  const positiveKeywords = filters && Array.isArray(filters.positive)
    ? filters.positive.filter((k): k is string => typeof k === "string" && Boolean(k.trim())).map((k) => k.trim()).slice(0, 12)
    : [];
  const notif = (obj.notifications && typeof obj.notifications === "object" ? obj.notifications : null) as Record<string, unknown> | null;
  const wh = (notif?.webhook && typeof notif.webhook === "object" ? notif.webhook : null) as Record<string, unknown> | null;
  const tokenConfigured = Boolean(
    (typeof wh?.callbackTokenEncrypted === "string" && wh.callbackTokenEncrypted.trim()) ||
      (typeof wh?.callbackToken === "string" && wh.callbackToken.trim()),
  );
  return {
    name: typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : null,
    engine: typeof obj.engine === "string" && obj.engine.trim() ? obj.engine.trim() : null,
    portalMode: typeof sel?.mode === "string" && sel.mode.trim() ? sel.mode.trim() : null,
    portalCount: portalIds ? portalIds.length : null,
    positiveKeywords,
    webhookEnabled: Boolean(wh?.enabled),
    webhookUrl: redactWebhookUrlForUi(wh?.callbackUrl),
    webhookDeliveryMode: typeof wh?.deliveryMode === "string" && wh.deliveryMode.trim() ? wh.deliveryMode.trim() : null,
    tokenConfigured,
  };
}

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

export type QueueListOptions = {
  qPage?: number;
  qPageSize?: number;
  qSearch?: string;
  qStatus?: string;
  rPage?: number;
  rPageSize?: number;
  rSearch?: string;
  rStatus?: string;
};

export async function listMysqlQueueAndRuns(
  username: string,
  canManageAll: boolean,
  opts: QueueListOptions = {},
): Promise<{
  queue: MysqlQueueItem[];
  queueTotal: number;
  queuePage: number;
  queuePageSize: number;
  queueTotalPages: number;
  runs: MysqlJobRunLog[];
  runsTotal: number;
  runsPage: number;
  runsPageSize: number;
  runsTotalPages: number;
}> {
  const qPageSize = Math.max(1, Math.min(100, Number(opts.qPageSize || 10)));
  const rPageSize = Math.max(1, Math.min(100, Number(opts.rPageSize || 10)));
  const reqQPage = Math.max(1, Number(opts.qPage || 1));
  const reqRPage = Math.max(1, Number(opts.rPage || 1));
  if (!isMysqlEnabled()) {
    return {
      queue: [],
      queueTotal: 0,
      queuePage: 1,
      queuePageSize: qPageSize,
      queueTotalPages: 1,
      runs: [],
      runsTotal: 0,
      runsPage: 1,
      runsPageSize: rPageSize,
      runsTotalPages: 1,
    };
  }
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const target = username.trim().toLowerCase();

  const qConds: string[] = [];
  const qParams: unknown[] = [];
  if (!canManageAll) {
    qConds.push("username = ?");
    qParams.push(target);
  }
  const qStatus = String(opts.qStatus || "").trim();
  if (qStatus && qStatus !== "ALL") {
    qConds.push("status = ?");
    qParams.push(qStatus);
  }
  const qSearch = String(opts.qSearch || "").trim();
  if (qSearch) {
    const like = `%${qSearch}%`;
    qConds.push("(job_id LIKE ? OR username LIKE ? OR COALESCE(worker_host, '') LIKE ? OR COALESCE(last_error, '') LIKE ?)");
    qParams.push(like, like, like, like);
  }
  const qWhere = qConds.length > 0 ? `WHERE ${qConds.join(" AND ")}` : "";

  const rConds: string[] = [];
  const rParams: unknown[] = [];
  if (!canManageAll) {
    rConds.push("username = ?");
    rParams.push(target);
  }
  const rStatus = String(opts.rStatus || "").trim();
  if (rStatus && rStatus !== "ALL") {
    rConds.push("status = ?");
    rParams.push(rStatus);
  }
  const rSearch = String(opts.rSearch || "").trim();
  if (rSearch) {
    const like = `%${rSearch}%`;
    rConds.push("(job_id LIKE ? OR username LIKE ? OR COALESCE(worker_host, '') LIKE ? OR COALESCE(error_message, '') LIKE ?)");
    rParams.push(like, like, like, like);
  }
  const rWhere = rConds.length > 0 ? `WHERE ${rConds.join(" AND ")}` : "";

  const [[qCountRow]] = (await pool.query(`SELECT COUNT(*) AS cnt FROM co_job_queue ${qWhere}`, qParams)) as [Array<{ cnt: number }>, unknown];
  const queueTotal = Number(qCountRow?.cnt || 0);
  const queueTotalPages = Math.max(1, Math.ceil(queueTotal / qPageSize));
  const queuePage = Math.min(reqQPage, queueTotalPages);
  const qOffset = (queuePage - 1) * qPageSize;

  const [[rCountRow]] = (await pool.query(`SELECT COUNT(*) AS cnt FROM co_job_runs ${rWhere}`, rParams)) as [Array<{ cnt: number }>, unknown];
  const runsTotal = Number(rCountRow?.cnt || 0);
  const runsTotalPages = Math.max(1, Math.ceil(runsTotal / rPageSize));
  const runsPage = Math.min(reqRPage, runsTotalPages);
  const rOffset = (runsPage - 1) * rPageSize;

  const [qRows] = await pool.query(
    `SELECT * FROM co_job_queue ${qWhere} ORDER BY created_at DESC LIMIT ${qPageSize} OFFSET ${qOffset}`,
    qParams,
  );
  const [rRows] = await pool.query(
    `SELECT * FROM co_job_runs ${rWhere} ORDER BY started_at DESC LIMIT ${rPageSize} OFFSET ${rOffset}`,
    rParams,
  );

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
        payloadSummary: summarizeQueuePayload(r.payload),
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

  return {
    queue,
    queueTotal,
    queuePage,
    queuePageSize: qPageSize,
    queueTotalPages,
    runs,
    runsTotal,
    runsPage,
    runsPageSize: rPageSize,
    runsTotalPages,
  };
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
