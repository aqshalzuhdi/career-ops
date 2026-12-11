import type { NextRequest } from "next/server";
import { userChildEnv } from "@/lib/career-ops";
import { withApiAuth } from "@/lib/user-context";
import { coreProfileEnv } from "@/lib/core/profile-path.mjs";
import { execFile } from "node:child_process";
import fs from "node:fs";
import { careerOpsRoot, rootScript } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _GETImpl() {
  const script = rootScript("stats");
  if (!fs.existsSync(script)) return Response.json({ available: false, stats: null });

  const stdout = await new Promise<string>((resolve) => {

    execFile(process.execPath, [script], { cwd: resolveCodeRoot(process.cwd(), process.env), env: userChildEnv(coreProfileEnv(careerOpsRoot())), timeout: 20_000, maxBuffer: 8 << 20, windowsHide: true }, (err, out) =>
      resolve(err ? "" : out || ""),
    );
  });

  try {

    const start = stdout.indexOf("{");
    if (start < 0) return Response.json({ available: false, stats: null });
    return Response.json({ available: true, stats: JSON.parse(stdout.slice(start)) });
  } catch {
    return Response.json({ available: false, stats: null });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}
