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
  const script = rootScript("rejection-latency");
  if (!fs.existsSync(script)) return Response.json({ available: false, reason: "no-script", data: null });

  const stdout = await new Promise<string>((resolve) => {

    execFile(process.execPath, [script], { cwd: resolveCodeRoot(process.cwd(), process.env), env: userChildEnv(coreProfileEnv(careerOpsRoot())), timeout: 20_000, maxBuffer: 8 << 20, windowsHide: true }, (_err, out) =>
      resolve(out || ""),
    );
  });

  try {
    const start = stdout.indexOf("{");
    if (start < 0) throw new Error("no JSON");
    return Response.json({ available: true, reason: null, data: JSON.parse(stdout.slice(start)) });
  } catch {
    return Response.json({ available: false, reason: "unparseable", data: null });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}
