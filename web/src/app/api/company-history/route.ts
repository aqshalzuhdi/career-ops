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

const MAX_COMPANY = 120;

async function _GETImpl(req: Request) {
  const raw = (new URL(req.url).searchParams.get("company") ?? "").trim();
  const company = raw.replace(/[\r\n\0]/g, "").slice(0, MAX_COMPANY);
  if (!company) return Response.json({ available: false, reason: "no-company", card: null });

  const script = rootScript("company-history");
  if (!fs.existsSync(script)) return Response.json({ available: false, reason: "no-script", card: null });

  const stdout = await new Promise<string>((resolve) => {

    execFile(
      process.execPath,
      [script, "--company", company],
      { cwd: resolveCodeRoot(process.cwd(), process.env), env: userChildEnv(coreProfileEnv(careerOpsRoot())), timeout: 20_000, maxBuffer: 8 << 20, windowsHide: true },

      (_err, out) => resolve(out || ""),
    );
  });

  try {
    const start = stdout.indexOf("{");
    if (start < 0) throw new Error("no JSON");
    return Response.json({ available: true, reason: null, card: JSON.parse(stdout.slice(start)) });
  } catch {
    return Response.json({ available: false, reason: "unparseable", card: null });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl(req as any));
}
