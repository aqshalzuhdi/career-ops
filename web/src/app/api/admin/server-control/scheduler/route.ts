import type { NextRequest } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import {
  readServerControlConfig,
  writeServerControlConfigAtomic,
} from "@/lib/server-control-store";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface HeartbeatRow extends RowDataPacket {
  worker_host: string;
  last_tick_at: number;
  last_tick_iso: string;
  status: string;
  last_error: string | null;
}

interface QueueCountRow extends RowDataPacket {
  status: string;
  cnt: number;
}

interface JobRunRow extends RowDataPacket {
  id: string;
  job_id: string;
  username: string;
  worker_host: string;
  status: string;
  roles_found: number;
  attempt: number;
  duration_ms: number | null;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_panel.read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const heartbeats: Array<{
        workerHost: string;
        lastTickAt: number;
        lastTickIso: string;
        status: string;
        lastError: string | null;
        freshness: "live" | "stale" | "offline";
      }> = [];
      const agentHeartbeats: Array<{
        nodeId: string;
        hostname: string;
        lastSeenAt: string;
        agentVersion: string;
        freshness: "live" | "stale" | "offline";
      }> = [];
      const queueCounts: Record<string, number> = {
        pending: 0,
        running: 0,
        completed: 0,
        failed: 0,
        cancelled: 0,
      };
      const recentRuns: Array<{
        id: string;
        jobId: string;
        username: string;
        workerHost: string;
        status: string;
        rolesFound: number;
        attempt: number;
        durationMs: number | null;
        errorMessage: string | null;
        startedAt: string;
        finishedAt: string | null;
      }> = [];

      let mysqlConnected = false;
      if (isMysqlEnabled()) {
        const pool = getMysqlPool();
        mysqlConnected = true;
        const nowMs = Date.now();
        try {
          const [hbRows] = await pool.query<HeartbeatRow[]>(
            "SELECT worker_host, last_tick_at, last_tick_iso, status, last_error FROM co_scheduler_heartbeat ORDER BY last_tick_at DESC LIMIT 20",
          );
          for (const r of hbRows) {
            const ageMs = nowMs - Number(r.last_tick_at || 0);
            const freshness =
              Number.isFinite(ageMs) && ageMs <= 180_000
                ? "live"
                : Number.isFinite(ageMs) && ageMs <= 600_000
                  ? "stale"
                  : "offline";
            heartbeats.push({
              workerHost: r.worker_host,
              lastTickAt: Number(r.last_tick_at || 0),
              lastTickIso: r.last_tick_iso,
              status: r.status || "ok",
              lastError: r.last_error,
              freshness,
            });
          }
        } catch {
        }

        try {
          const [qRows] = await pool.query<QueueCountRow[]>(
            "SELECT status, COUNT(*) AS cnt FROM co_job_queue GROUP BY status",
          );
          for (const r of qRows) {
            const key = String(r.status || "").toLowerCase();
            queueCounts[key] = Number(r.cnt || 0);
          }
        } catch {
        }

        try {
          const [runRows] = await pool.query<JobRunRow[]>(
            "SELECT id, job_id, username, worker_host, status, roles_found, attempt, duration_ms, error_message, started_at, finished_at FROM co_job_runs ORDER BY started_at DESC LIMIT 100",
          );
          for (const r of runRows) {
            recentRuns.push({
              id: r.id,
              jobId: r.job_id,
              username: r.username,
              workerHost: r.worker_host,
              status: r.status,
              rolesFound: Number(r.roles_found || 0),
              attempt: Number(r.attempt || 1),
              durationMs: r.duration_ms === null ? null : Number(r.duration_ms),
              errorMessage: r.error_message,
              startedAt: r.started_at,
              finishedAt: r.finished_at,
            });
          }
        } catch {
        }
      }

      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "GET",
        path: "/api/admin/server-control/scheduler",
        status: 200,
        detail: `read scheduler telemetry (workers=${heartbeats.length}, runs=${recentRuns.length})`,
      });

      if (mysqlConnected) {
        try {
          const pool = getMysqlPool();
          const [agentRows] = await pool.query<RowDataPacket[]>(
            "SELECT node_id, hostname, DATE_FORMAT(last_seen_at, '%Y-%m-%dT%H:%i:%sZ') AS last_seen_utc, TIMESTAMPDIFF(SECOND, last_seen_at, UTC_TIMESTAMP()) AS age_sec, agent_version FROM co_server_node_heartbeats ORDER BY last_seen_at DESC LIMIT 50",
          );
          const nowMs = Date.now();
          for (const row of agentRows) {
            const utcStr = typeof row.last_seen_utc === "string" && row.last_seen_utc.endsWith("Z")
              ? row.last_seen_utc
              : "";
            const rawAgeSec = row.age_sec === null || row.age_sec === undefined ? Number.NaN : Number(row.age_sec);
            const seenMs = utcStr ? Date.parse(utcStr) : Number.NaN;
            const ageSec = Number.isFinite(rawAgeSec)
              ? Math.max(0, rawAgeSec)
              : Number.isFinite(seenMs)
                ? Math.max(0, Math.round((nowMs - seenMs) / 1000))
                : Number.NaN;
            const freshness =
              Number.isFinite(ageSec) && ageSec <= 180
                ? "live"
                : Number.isFinite(ageSec) && ageSec <= 600
                  ? "stale"
                  : "offline";
            agentHeartbeats.push({
              nodeId: String(row.node_id || ""),
              hostname: String(row.hostname || ""),
              lastSeenAt: utcStr || (Number.isFinite(seenMs) ? new Date(seenMs).toISOString() : ""),
              agentVersion: String(row.agent_version || ""),
              freshness,
            });
          }
        } catch {
        }
      }

      return NextResponse.json(
        {
          mysqlConnected,
          heartbeats,
          agentHeartbeats,
          queueCounts,
          recentRuns,
          checkedAt: new Date().toISOString(),
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-scheduler",
        method: "GET",
        path: "/api/admin/server-control/scheduler",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not load scheduler telemetry." },
        { status: 500 },
      );
    }
  });
}


export async function POST(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_scheduler.manage")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const body = (await req.json().catch(() => ({}))) as {
        action?: string;
        jobId?: string;
        queueId?: string;
      };
      const action = String(body.action || "").trim();
      const jobId = String(body.jobId || "").trim();
      const queueId = String(body.queueId || "").trim();
      if (!["retry", "cancel", "block"].includes(action) || (!jobId && !queueId)) {
        return NextResponse.json({ error: "Invalid action or missing jobId/queueId." }, { status: 400 });
      }

      let affected = 0;
      if (action === "block" && jobId) {
        const cfg = readServerControlConfig();
        const nextDisabled = new Set(cfg.schedulerPolicy.disabledJobIds || []);
        nextDisabled.add(jobId);
        cfg.schedulerPolicy.disabledJobIds = Array.from(nextDisabled);
        cfg.updatedAt = new Date().toISOString();
        cfg.updatedBy = user.username;
        writeServerControlConfigAtomic(cfg);
      }

      if (isMysqlEnabled()) {
        const pool = getMysqlPool();
        const nowMs = Date.now();
        if (action === "retry") {
          const [res] = queueId
            ? await pool.query(
                "UPDATE co_job_queue SET status = 'pending', attempts = 0, last_error = NULL, available_at = ?, reserved_at = NULL, finished_at = NULL WHERE id = ?",
                [nowMs, queueId],
              )
            : await pool.query(
                "UPDATE co_job_queue SET status = 'pending', attempts = 0, last_error = NULL, available_at = ?, reserved_at = NULL, finished_at = NULL WHERE job_id = ? AND status IN ('failed', 'cancelled') ORDER BY created_at DESC LIMIT 1",
                [nowMs, jobId],
              );
          affected = Number((res as { affectedRows?: number })?.affectedRows || 0);
        } else if (action === "cancel") {
          const [res] = queueId
            ? await pool.query(
                "UPDATE co_job_queue SET status = 'cancelled', finished_at = ? WHERE id = ? AND status IN ('pending', 'running')",
                [nowMs, queueId],
              )
            : await pool.query(
                "UPDATE co_job_queue SET status = 'cancelled', finished_at = ? WHERE job_id = ? AND status IN ('pending', 'running')",
                [nowMs, jobId],
              );
          affected = Number((res as { affectedRows?: number })?.affectedRows || 0);
        } else if (action === "block" && jobId) {
          const [res] = await pool.query(
            "UPDATE co_job_queue SET status = 'cancelled', last_error = 'Blocked by admin', finished_at = ? WHERE job_id = ? AND status IN ('pending', 'running')",
            [nowMs, jobId],
          );
          affected = Number((res as { affectedRows?: number })?.affectedRows || 0);
        }
      }

      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "POST",
        path: "/api/admin/server-control/scheduler",
        status: 200,
        detail: `job action=${action} jobId=${jobId || queueId} affected=${affected}`,
      });

      return NextResponse.json({ ok: true, action, jobId, affected });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-scheduler",
        method: "POST",
        path: "/api/admin/server-control/scheduler",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not run job queue action." },
        { status: 500 },
      );
    }
  });
}
