import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { withFollowupsLock, FollowupsBusyError } from "@/lib/core/followups-lock";
import { followupsEnabledFromProfile } from "@/lib/followups-setting.mjs";

export { FollowupsBusyError };

export function followupsLogPath(): string {
  const override = process.env.CAREER_OPS_FOLLOWUPS;
  if (override) {

    return path.resolve(resolveCodeRoot(process.cwd(), process.env), override);
  }
  return path.join(careerOpsRoot(), "data", "follow-ups.md");
}

let queue: Promise<unknown> = Promise.resolve();
export function withLogLock<T>(fn: () => T | Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function withFollowupsWrite<T>(file: string, fn: () => T | Promise<T>): Promise<T> {
  return withLogLock(() => withFollowupsLock(file, fn));
}

export function followupsWriteError(e: unknown, fallback = "write failed"): Response {
  if (e instanceof FollowupsBusyError) {
    return Response.json(
      { error: "follow-ups file is busy - try again in a moment" },
      { status: 409, headers: { "Retry-After": "1" } },
    );
  }
  return Response.json({ error: e instanceof Error ? e.message : fallback }, { status: 500 });
}

export function readFollowupsEnabled(): boolean {
  try {
    return followupsEnabledFromProfile(yaml.load(fs.readFileSync(getProfilePath(careerOpsRoot()), "utf8")));
  } catch {
    return true;
  }
}
