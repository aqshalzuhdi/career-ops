import type { NextRequest } from "next/server";
import { userChildEnv } from "@/lib/career-ops";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";
import { recordDirectJobRun } from "@/lib/mysql-queue";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getScheduledJob } from "@/lib/scheduled-jobs";
import { isSafeScheduledId } from "@/lib/scheduled-jobs-store.mjs";
import { stderrCause } from "@/lib/scheduled-scan-error.mjs";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { recordErrorLog } from "@/lib/error-logger";
import { pathToFileURL } from "node:url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TIMEOUT_MS = 76 * 60 * 1_000;
const KILL_GRACE_MS = 5_000;
const MAX_OUTPUT = 512 * 1024;

type RouteContext = { params: Promise<{ id: string }> };

function runJob(runner: string, id: string) {
  return new Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }>((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
    let killTimer: ReturnType<typeof setTimeout> | null = null;

    const finish = (result: { code: number | null; stdout: string; stderr: string; timedOut: boolean }) => {
      if (settled) return;
      settled = true;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      resolve(result);
    };

    let child;
    try {
      child = spawn(process.execPath, [runner, "--job", id], {
        cwd: resolveCodeRoot(process.cwd(), process.env),
        env: userChildEnv(process.env),
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (error) {
      finish({ code: 1, stdout, stderr: error instanceof Error ? error.message : "Could not start scheduled scan.", timedOut });
      return;
    }

    const append = (current: string, chunk: Buffer) => (current + chunk.toString()).slice(-MAX_OUTPUT);
    child.stdout.on("data", (chunk: Buffer) => { stdout = append(stdout, chunk); });
    child.stderr.on("data", (chunk: Buffer) => { stderr = append(stderr, chunk); });

    timeoutTimer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      try { child.kill("SIGTERM"); } catch {  }
      killTimer = setTimeout(() => {
        if (settled) return;
        try { child.kill("SIGKILL"); } catch {  }
      }, KILL_GRACE_MS);
    }, TIMEOUT_MS);

    child.once("error", (error) => {
      finish({ code: 1, stdout, stderr: error.message, timedOut });
    });
    child.once("close", (code) => {
      finish({ code, stdout, stderr, timedOut });
    });
  });
}

async function _POSTImpl(_req: Request, { params }: RouteContext) {
  const { id } = await params;
  if (!isSafeScheduledId(id)) return NextResponse.json({ error: "Invalid scheduled job identifier." }, { status: 400 });
  let job;
  try {
    job = getScheduledJob(id);
    if (!job || job.status === "deleted") return NextResponse.json({ error: "Scheduled job not found" }, { status: 404 });
  } catch {
    return NextResponse.json({ error: "Could not read scheduled jobs." }, { status: 500 });
  }

  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const runner = path.join(codeRoot, "web", "scripts", "scheduled-jobs-runner.mjs");
  const activeUser = getActiveUserContext();
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const runId = activeUser
    ? await recordDirectJobRun({ username: activeUser.username, jobId: id, status: "running", startedAt })
    : undefined;

  if (job.engine === "vault" || job.engine === "hybrid") {
    if (!isMysqlEnabled()) {
      const message = "Central queue storage is required for vault/hybrid scheduled scans.";
      if (activeUser && runId) {
        await recordDirectJobRun({ runId, username: activeUser.username, jobId: id, status: "failed", rolesFound: 0, durationMs: Date.now() - startedMs, errorMessage: message, startedAt });
      }
      return NextResponse.json({ error: message }, { status: 400 });
    }
    const explorerPath = path.join(codeRoot, "web", "scripts", "portal-explorer-worker.mjs");
    if (!fs.existsSync(explorerPath)) {
      const message = "Portal explorer worker is not installed.";
      if (activeUser && runId) {
        await recordDirectJobRun({ runId, username: activeUser.username, jobId: id, status: "failed", rolesFound: 0, durationMs: Date.now() - startedMs, errorMessage: message, startedAt });
      }
      return NextResponse.json({ error: message }, { status: 404 });
    }

    const owner = activeUser?.username || "default";
    const bgJob = job;
    setImmediate(async () => {
      try {
        await ensureMysqlSchema();
        const pool = getMysqlPool();
        const explorerMod = await import(/* webpackIgnore: true */ pathToFileURL(explorerPath).href) as {
          runPortalExplorerCycle: (pool: unknown, opts: { owner: string; limit: number; ignoreSchedule: boolean }) => Promise<{ explored?: number; due?: number; skipped?: boolean; reason?: string }>;
          scanCustomPortalUrls: (pool: unknown, opts: { owner: string; urls: string[]; titleKeywords: string[]; locationKeywords: string[] }) => Promise<{ found?: number; queued?: number; errors?: unknown[] }>;
        };
        const vaultOut = await explorerMod.runPortalExplorerCycle(pool, { owner, limit: 25, ignoreSchedule: true });
        const customUrls = Array.isArray(bgJob.customPortals) ? bgJob.customPortals : [];
        const titleKw = Array.isArray(bgJob.filters?.positive) ? bgJob.filters.positive : [];
        const locKw = Array.isArray(bgJob.filters?.allow) ? bgJob.filters.allow : [];
        const customOut = customUrls.length > 0
          ? await explorerMod.scanCustomPortalUrls(pool, { owner, urls: customUrls, titleKeywords: titleKw, locationKeywords: locKw })
          : { found: 0, queued: 0 };

        let atsFound = 0;
        let atsError: string | null = null;
        let atsBatchStats: Record<string, unknown> | undefined;
        if (bgJob.engine === "hybrid" && fs.existsSync(runner)) {
          const atsRes = await runJob(runner, id);
          if (!atsRes.timedOut && atsRes.code === 0) {
            try {
              const parsed = JSON.parse(atsRes.stdout.trim()) as { rolesFound?: unknown; batchStats?: Record<string, unknown> };
              atsFound = Number(parsed.rolesFound || 0);
              atsBatchStats = parsed.batchStats;
            } catch {}
          } else {
            atsError = atsRes.timedOut ? "ATS sub-scan timed out." : (stderrCause(atsRes.stderr) || "ATS sub-scan failed.");
          }
        }

        const rolesFound = Number(vaultOut.explored || 0) + Number(customOut.queued || 0) + atsFound;
        const summary = { rolesFound, vault: vaultOut, custom: customOut, atsFound, atsError, batchStats: atsBatchStats };
        if (activeUser && runId) {
          await recordDirectJobRun({
            runId,
            username: activeUser.username,
            jobId: id,
            status: "success",
            rolesFound,
            durationMs: Date.now() - startedMs,
            stdoutTail: JSON.stringify(summary),
            startedAt,
          });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Vault scan failed.";
        if (activeUser && runId) {
          await recordDirectJobRun({
            runId,
            username: activeUser.username,
            jobId: id,
            status: "failed",
            rolesFound: 0,
            durationMs: Date.now() - startedMs,
            errorMessage: message,
            startedAt,
          });
        }
        await recordErrorLog({
          username: owner,
          source: "scheduled-jobs-run",
          method: "POST",
          path: `/api/scheduled-jobs/${id}/run`,
          status: 500,
          error: err,
        }).catch(() => {});
      }
    });

    return NextResponse.json(
      {
        success: true,
        queued: true,
        runId: runId || null,
        rolesFound: 0,
        message: "Scan started in background. Check Run History for batch progress.",
      },
      { status: 202 },
    );
  }

  if (!fs.existsSync(runner)) {
    const message = "Scheduled job runner is not installed.";
    if (activeUser && runId) {
      await recordDirectJobRun({
        runId,
        username: activeUser.username,
        jobId: id,
        status: "failed",
        rolesFound: 0,
        durationMs: Date.now() - startedMs,
        errorMessage: message,
        startedAt,
      });
    }
    return NextResponse.json({ error: message }, { status: 404 });
  }

  const owner = activeUser?.username || "default";
  setImmediate(async () => {
    try {
      const result = await runJob(runner, id);
      const durationMs = Date.now() - startedMs;
      let rolesFound = 0;
      if (!result.timedOut && result.code === 0) {
        try {
          const parsed = JSON.parse(result.stdout.trim()) as { rolesFound?: unknown };
          if (Number.isFinite(Number(parsed.rolesFound))) rolesFound = Number(parsed.rolesFound);
        } catch {}
      }
      if (activeUser && runId) {
        await recordDirectJobRun({
          runId,
          username: activeUser.username,
          jobId: id,
          status: !result.timedOut && result.code === 0 ? "success" : "failed",
          rolesFound,
          durationMs,
          stdoutTail: result.stdout,
          errorMessage: result.timedOut
            ? "Scheduled scan timed out."
            : result.code !== 0
              ? (stderrCause(result.stderr) || result.stderr || "Scan failed.")
              : undefined,
          startedAt,
        });
      }
      if (result.timedOut || result.code !== 0) {
        const message = result.timedOut
          ? "Scheduled scan timed out."
          : (stderrCause(result.stderr) || "Scan failed.");
        const status = result.timedOut ? 504 : (/lock timeout/i.test(message) ? 409 : 500);
        await recordErrorLog({
          username: owner,
          source: "scheduled-jobs-run",
          method: "POST",
          path: `/api/scheduled-jobs/${id}/run`,
          status,
          error: new Error(message),
        }).catch(() => {});
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Scheduled scan failed.";
      if (activeUser && runId) {
        await recordDirectJobRun({
          runId,
          username: activeUser.username,
          jobId: id,
          status: "failed",
          rolesFound: 0,
          durationMs: Date.now() - startedMs,
          errorMessage: message,
          startedAt,
        }).catch(() => {});
      }
      await recordErrorLog({
        username: owner,
        source: "scheduled-jobs-run",
        method: "POST",
        path: `/api/scheduled-jobs/${id}/run`,
        status: 500,
        error: err,
      }).catch(() => {});
    }
  });

  return NextResponse.json(
    {
      success: true,
      queued: true,
      runId: runId || null,
      rolesFound: 0,
      message: "Scan started in background. Check Run History for batch progress.",
    },
    { status: 202 },
  );
}

export async function POST(req: NextRequest, context: any) {
  return withApiAuth(req, () => _POSTImpl(req as any, context));
}
