import type { NextRequest } from "next/server";
import { userChildEnv } from "@/lib/career-ops";
import { withApiAuth } from "@/lib/user-context";
import { coreProfileEnv } from "@/lib/core/profile-path.mjs";
import { execFile, type ExecFileException } from "node:child_process";
import fs from "node:fs";
import { careerOpsRoot, rootScript } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { selectDueFollowups, pickNextUpcoming, selectUpcomingFollowups } from "@/lib/core/followup-view.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _GETImpl(req: Request) {
  const full = new URL(req.url).searchParams.get("full") === "1";
  const script = rootScript("followup-cadence");
  if (!fs.existsSync(script)) {
    return Response.json({ available: false, metadata: null, entries: [], upcoming: [], nextUpcoming: null });
  }
  const { stdout, failure } = await new Promise<{ stdout: string; failure: string | null }>((resolve) => {

    execFile(process.execPath, [script, "--json"], { cwd: resolveCodeRoot(process.cwd(), process.env), env: userChildEnv(coreProfileEnv(careerOpsRoot())), timeout: 12_000, windowsHide: true }, (err, out, errOut) => {
      const stdout = out || "";
      resolve({ stdout, failure: err ? cadenceFailure(err, stdout, errOut || "") : null });
    });
  });

  if (failure) return Response.json({ error: failure }, { status: 500 });
  try {
    const start = stdout.indexOf("{");
    const j = JSON.parse(stdout.slice(start));
    const entries = Array.isArray(j.entries) ? j.entries : [];
    const upcoming = selectUpcomingFollowups(entries, full ? undefined : 8);
    if (full) {
      return Response.json({
        available: true,
        metadata: j.metadata ?? null,
        entries,
        upcoming,
        cadenceConfig: j.cadenceConfig ?? null,
        followupsEnabled: j.followupsEnabled !== false,
      });
    }

    const due = selectDueFollowups(entries, 8);
    const nextUpcoming = due.length ? null : pickNextUpcoming(entries);
    return Response.json({ available: true, metadata: j.metadata ?? null, entries: due, upcoming, nextUpcoming, followupsEnabled: j.followupsEnabled !== false });
  } catch {
    return Response.json({ error: "followup-cadence.mjs printed no JSON" }, { status: 500 });
  }
}

function cadenceFailure(err: ExecFileException, stdout: string, stderr: string): string {
  if (err.killed) return "followup-cadence.mjs timed out after 12s";
  try {
    const j = JSON.parse(stdout.slice(stdout.indexOf("{")));
    if (typeof j.error === "string" && j.error) return j.error;
  } catch {}
  const how = typeof err.code === "string" ? err.code : err.signal ? `killed by ${err.signal}` : `exit code ${err.code}`;

  const lines = stderr.split("\n").filter((l) => l.trim() && !/^Node\.js v\d/.test(l));
  const said = (lines.find((l) => /^\w*Error\b/.test(l)) ?? lines.pop())?.trim();
  return said ? `followup-cadence.mjs ${how}: ${said.slice(0, 300)}` : `followup-cadence.mjs ${how}`;
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl(req as any));
}
