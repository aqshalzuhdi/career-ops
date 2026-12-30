import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { careerOpsRoot } from "@/lib/career-ops";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { readLockStatus } from "./scheduled-jobs-store.mjs";
import { externalScheduleStatus, osScheduleStatus, schedulerIsExternal } from "./scheduled-os-schedule.mjs";
import { scheduledRunnerResourcePath, scheduledStorePath } from "./scheduled-runner-path.mjs";

const execFileAsync = promisify(execFile);
const TASK_NAME = "career-ops recurring scan";
const LAUNCHD_LABEL = "io.career-ops.scheduled-scan";

export type SchedulerStatus = {
  platform: NodeJS.Platform;
  available: boolean;
  running: boolean;
  /** CAREER_OPS_SCHEDULER=external: an outside scheduler runs the runner. */
  external: boolean;
  task: {
    exists: boolean | null;
    enabled: boolean;
    status: string | null;
    nextRun: string | null;
    lastRun: string | null;
  };
};

const EMPTY_TASK: SchedulerStatus["task"] = { exists: false, enabled: false, status: null, nextRun: null, lastRun: null };

function readTickMtimeMs(): number | null {
  const roots = new Set([careerOpsRoot(), resolveCodeRoot(process.cwd(), process.env)]);
  let best: number | null = null;
  for (const r of roots) {
    try {
      const mtime = fs.statSync(scheduledStorePath(r) + ".tick").mtimeMs;
      if (Number.isFinite(mtime) && mtime > 0) {
        best = best === null ? mtime : Math.max(best, mtime);
      }
    } catch {
      // Ignore missing tick file for this root.
    }
  }
  return best;
}

async function readUnixTask(platform: "darwin" | "linux"): Promise<SchedulerStatus["task"]> {
  const tickMtimeMs = readTickMtimeMs();
  const now = new Date();
  if (platform === "linux") {
    let crontabText = "";
    try {
      crontabText = (await execFileAsync("crontab", ["-l"], { timeout: 5_000 })).stdout;
    } catch {
      // No crontab, or crontab is missing: nothing is installed.
    }
    return osScheduleStatus({ platform, crontabText, launchctlExitCode: null, tickMtimeMs, now });
  }

  const uid = process.getuid?.();
  if (uid === undefined) return { ...EMPTY_TASK };
  let launchctlExitCode = 0;
  try {
    await execFileAsync("launchctl", ["print", `gui/${uid}/${LAUNCHD_LABEL}`], { timeout: 5_000 });
  } catch {
    // launchctl exits non-zero (113) when the job is not loaded; only zero matters.
    launchctlExitCode = 1;
  }
  return osScheduleStatus({ platform, crontabText: "", launchctlExitCode, tickMtimeMs, now });
}

async function readExternalTickMs(): Promise<number | null> {
  let best = readTickMtimeMs();
  if (!isMysqlEnabled()) return best;
  try {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query("SELECT MAX(last_tick_at) AS max_tick FROM co_scheduler_heartbeat");
    const row = Array.isArray(rows) ? (rows[0] as { max_tick?: unknown } | undefined) : undefined;
    const mysqlTick = Number(row?.max_tick || 0);
    if (Number.isFinite(mysqlTick) && mysqlTick > 0) {
      best = best ? Math.max(best, mysqlTick) : mysqlTick;
    }
  } catch (err) {
    console.error("[scheduler-status] heartbeat read failed:", err instanceof Error ? err.message : String(err));
  }
  return best;
}

async function readTask(): Promise<SchedulerStatus["task"]> {
  if (schedulerIsExternal()) return externalScheduleStatus({ tickMtimeMs: await readExternalTickMs(), now: new Date() });
  if (process.platform === "darwin" || process.platform === "linux") return readUnixTask(process.platform);
  if (process.platform !== "win32") return { ...EMPTY_TASK };

  const script = [
    `$task = Get-ScheduledTask -TaskName '${TASK_NAME}' -ErrorAction SilentlyContinue`,
    "if (-not $task) { Write-Output '{\"exists\":false}'; exit 0 }",
    `$info = Get-ScheduledTaskInfo -TaskName '${TASK_NAME}'`,
    "$result = [PSCustomObject]@{",
    "  exists = $true",
    "  enabled = ($task.State -ne 'Disabled')",
    "  status = [string]$task.State",
    "  nextRun = if ($info.NextRunTime -gt [DateTime]::MinValue) { $info.NextRunTime.ToString('o') } else { $null }",
    "  lastRun = if ($info.LastRunTime -gt [DateTime]::MinValue) { $info.LastRunTime.ToString('o') } else { $null }",
    "}",
    "$result | ConvertTo-Json -Compress",
  ].join("; ");

  try {
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { windowsHide: true, timeout: 15_000, maxBuffer: 128 * 1024 },
    );
    const parsed = JSON.parse(stdout.trim()) as Partial<SchedulerStatus["task"]>;
    return {
      exists: parsed.exists === true,
      enabled: parsed.enabled === true,
      status: typeof parsed.status === "string" ? parsed.status : null,
      nextRun: typeof parsed.nextRun === "string" ? parsed.nextRun : null,
      lastRun: typeof parsed.lastRun === "string" ? parsed.lastRun : null,
    };
  } catch {
    return { exists: null, enabled: false, status: null, nextRun: null, lastRun: null };
  }
}

export async function schedulerStatus(): Promise<SchedulerStatus> {
  const root = careerOpsRoot();
  const runner = path.join(resolveCodeRoot(process.cwd(), process.env), "web", "scripts", "scheduled-jobs-runner.mjs");
  const runnerLock = scheduledRunnerResourcePath(scheduledStorePath(root));
  const lock = readLockStatus(runnerLock, { staleMs: 25 * 60 * 1_000 * 3 + 60_000 });
  return {
    platform: process.platform,
    available: fs.existsSync(runner),
    running: lock.active && !lock.stale,
    external: schedulerIsExternal(),
    task: await readTask(),
  };
}
