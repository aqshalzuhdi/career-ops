import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { enqueueReplicationEvent } from "@/lib/replication-outbox";
import {
  ALLOWED_SERVER_COMMANDS,
  cancelPendingServerCommandAsync,
  enqueueServerCommandAsync,
  listServerCommandsAsync,
} from "@/lib/server-control-queue";
import {
  readServerControlConfig,
  writeServerControlConfigAtomic,
} from "@/lib/server-control-store";
import { spawn } from "node:child_process";
import path from "node:path";
import { saveServerControlConfigToMysqlAsync } from "@/lib/server-control-config-mysql";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_panel.read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const commands = await listServerCommandsAsync();
    void appendTrafficLog({
      username: user.username,
      category: "ADMIN",
      method: "GET",
      path: "/api/admin/server-control/commands",
      status: 200,
      detail: `list commands (count=${commands.length})`,
    });
    return NextResponse.json(
      { allowed: ALLOWED_SERVER_COMMANDS, commands },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (
      !hasPermission(user, "admin.server_scheduler.manage") &&
      !hasPermission(user, "admin.server_sync.execute")
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const body = (await req.json().catch(() => ({}))) as {
        action?: string;
        commandId?: string;
        targetNodeId?: string;
        params?: Record<string, unknown>;
      };
      const action = String(body.action || "").trim();
      if ((action === "cancel_command" || action === "force_cancel_command") && body.commandId) {
        const force = action === "force_cancel_command";
        const ok = await cancelPendingServerCommandAsync(body.commandId, user.username, force);
        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/commands",
          status: ok ? 200 : 404,
          detail: `${action} id=${body.commandId} ok=${ok}`,
        });
        return NextResponse.json({ ok, commandId: body.commandId, forced: force });
      }
      if (action === "scheduler.pause_all" || action === "scheduler.resume_all") {
        const cfg = readServerControlConfig();
        cfg.schedulerPolicy.globalPaused = action === "scheduler.pause_all";
        cfg.updatedAt = new Date().toISOString();
        cfg.updatedBy = user.username;
        writeServerControlConfigAtomic(cfg);
        void saveServerControlConfigToMysqlAsync(cfg);
      }
      if (action === "scheduler.disable_job" || action === "scheduler.enable_job") {
        const rawJobId = String((body.params as { jobId?: string } | undefined)?.jobId || "").trim();
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(rawJobId)) {
          return NextResponse.json({ error: "Invalid or missing params.jobId" }, { status: 400 });
        }
        const cfg = readServerControlConfig();
        const prev = Array.isArray(cfg.schedulerPolicy.disabledJobIds) ? cfg.schedulerPolicy.disabledJobIds : [];
        cfg.schedulerPolicy.disabledJobIds =
          action === "scheduler.disable_job"
            ? Array.from(new Set([...prev, rawJobId]))
            : prev.filter((id) => id !== rawJobId);
        cfg.updatedAt = new Date().toISOString();
        cfg.updatedBy = user.username;
        writeServerControlConfigAtomic(cfg);
        void saveServerControlConfigToMysqlAsync(cfg);
      }
      if (action === "scheduler.run_now") {
        const rawJobId = String((body.params as { jobId?: string } | undefined)?.jobId || "").trim();
        const runnerPath = path.resolve(process.cwd(), "scripts", "scheduled-jobs-runner.mjs");
        const args = [runnerPath, "--once"];
        if (rawJobId && /^[a-zA-Z0-9_-]{1,64}$/.test(rawJobId)) {
          args.push("--job", rawJobId);
        }
        try {
          const child = spawn(process.execPath || "/usr/bin/node", args, {
            detached: true,
            stdio: "ignore",
          });
          child.unref();
        } catch (spawnErr) {
          void recordErrorLog({
            source: "api-admin-server-control-commands",
            username: user.username,
            error: spawnErr,
            context: { action: "scheduler.run_now", jobId: rawJobId || null },
          });
        }
      }
      const command = await enqueueServerCommandAsync({
        action,
        targetNodeId: body.targetNodeId,
        params: body.params,
        requestedBy: user.username,
      });
      if (
        action === "replication.full_sync" ||
        action === "replication.catch_up" ||
        action === "storage.clone_empty" ||
        action === "redis.clone_empty"
      ) {
        const targetId = String((body.params as { targetId?: string } | undefined)?.targetId || command.targetNodeId || "all");
        enqueueReplicationEvent({
          table: action === "storage.clone_empty" ? "object_storage" : action === "redis.clone_empty" ? "redis_cache" : "mysql_cluster",
          op: "upsert",
          pk: `${action}:${targetId}:${command.id}`,
        });
      }
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "POST",
        path: "/api/admin/server-control/commands",
        status: 200,
        detail: `${action} -> ${command.targetNodeId}`,
      });
      return NextResponse.json({ command });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-commands",
        method: "POST",
        path: "/api/admin/server-control/commands",
        status: 400,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not enqueue command." },
        { status: 400 },
      );
    }
  });
}
