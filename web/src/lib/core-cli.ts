import { coreProfileEnv } from "@/lib/core/profile-path.mjs";
import { execFile } from "node:child_process";
import { careerOpsRoot, rootScript, userChildEnv } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";

const CORE_CLI_TIMEOUT_MS = 30_000;

const LOCK_WAIT_DEFAULT_MS = 10_000;
const LOCK_WAIT_CEILING_MS = CORE_CLI_TIMEOUT_MS - 5_000;

function boundedLockWait(): Record<string, string> {
  const raw = Number(process.env.CAREER_OPS_TRACKER_LOCK_TIMEOUT_MS);
  const requested = Number.isFinite(raw) && raw > 0 ? raw : LOCK_WAIT_DEFAULT_MS;
  const wait = String(Math.min(requested, LOCK_WAIT_CEILING_MS));

  return { CAREER_OPS_TRACKER_LOCK_TIMEOUT_MS: wait, CAREER_OPS_FOLLOWUPS_LOCK_TIMEOUT_MS: wait };
}

export type CliResult = { code: number; stdout: string; stderr: string; spawnFailed: boolean; timedOut: boolean };

export function runCoreCli(script: string, args: string[], opts?: { signal?: AbortSignal; input?: string; maxBuffer?: number }): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [rootScript(script), ...args],
      {
        cwd: resolveCodeRoot(process.cwd(), process.env),
        timeout: CORE_CLI_TIMEOUT_MS,
        signal: opts?.signal,
        ...(opts?.maxBuffer === undefined ? {} : { maxBuffer: opts.maxBuffer }),
        env: { ...userChildEnv(coreProfileEnv(careerOpsRoot())), ...boundedLockWait() },

        windowsHide: true,
      },
      (err, stdout, stderr) => {

        const e = err as (NodeJS.ErrnoException & { killed?: boolean }) | null;
        const timedOut = e?.killed === true;
        const code = typeof e?.code === "number" ? e.code : e ? -1 : 0;
        resolve({
          code,
          stdout: stdout || "",
          stderr: stderr || "",
          spawnFailed: !timedOut && code === -1,
          timedOut,
        });
      },
    );
    if (opts?.input !== undefined) {
      child.stdin?.on("error", () => {  });
      child.stdin?.end(opts.input);
    }
  });
}

export function runSetStatus(args: string[]): Promise<CliResult> {
  return runCoreCli("set-status", args);
}
