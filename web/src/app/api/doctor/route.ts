import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { coreProfileEnv } from "@/lib/core/profile-path.mjs";
import { execFile } from "node:child_process";
import fs from "node:fs";
import { careerOpsRoot, rootScript, userChildEnv } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { unsafeDataRootMessage } from "@/lib/core/data-root.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAVAILABLE = { available: false, onboardingNeeded: false, missing: [], unpersonalized: [], warnings: [] };

function doctorEnv(): NodeJS.ProcessEnv {
  try {
    return userChildEnv(coreProfileEnv(careerOpsRoot()));
  } catch (err) {
    if (!unsafeDataRootMessage(err)) throw err;
    return { ...process.env };
  }
}

async function _GETImpl() {
  const doctor = rootScript("doctor");
  if (!fs.existsSync(doctor)) {
    return Response.json(UNAVAILABLE);
  }

  const env = doctorEnv();
  const { exitedWithError, stdout } = await new Promise<{ exitedWithError: boolean; stdout: string }>((resolve) => {
    execFile(process.execPath, [doctor, "--json"], { cwd: resolveCodeRoot(process.cwd(), process.env), env, timeout: 10_000, windowsHide: true }, (err, out) =>
      resolve({ exitedWithError: !!err, stdout: out || "" }),
    );
  });
  if (!stdout.trim()) return Response.json(UNAVAILABLE);
  try {
    const j = JSON.parse(stdout.trim().split("\n").pop() || "");

    if (typeof j?.onboardingNeeded !== "boolean") throw new Error("doctor --json without onboardingNeeded");

    const refusedRoot = j.dataRootError?.code === "CAREER_OPS_UNSAFE_DATA_ROOT" && j.onboardingNeeded === true;
    if (exitedWithError && !refusedRoot) return Response.json(UNAVAILABLE);
    return Response.json({ available: true, onboardingNeeded: j.onboardingNeeded, missing: j.missing ?? [], unpersonalized: j.unpersonalized ?? [], warnings: j.warnings ?? [] });
  } catch {
    return Response.json(UNAVAILABLE);
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}
