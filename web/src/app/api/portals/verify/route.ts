import type { NextRequest } from "next/server";
import { userChildEnv, careerOpsRoot, portalsConfigPath, rootScript } from "@/lib/career-ops";
import { withApiAuth } from "@/lib/user-context";
import type { AuthenticatedUser } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { coreProfileEnv } from "@/lib/core/profile-path.mjs";
import { execFile } from "node:child_process";
import fs from "node:fs";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { countVerifiableEntries, verifyTimeoutMs } from "@/lib/portals-verify-budget.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 1200;

const STATUS: Record<string, "live" | "empty" | "broken" | "skipped"> = {
  "✅": "live",
  "🟡": "empty",
  "❌": "broken",
  "➖": "skipped",
};

async function _GETImpl(req: NextRequest, user: AuthenticatedUser | null) {
  const root = careerOpsRoot();
  const username = user?.username || "local";
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "-";
  const verifyPortals = rootScript("verify-portals");
  if (!fs.existsSync(verifyPortals)) {
    return Response.json({ available: false, configured: false, companies: [] });
  }
  const portalsFile = portalsConfigPath(root);
  if (!fs.existsSync(portalsFile)) {
    return Response.json({ available: true, configured: false, companies: [] });
  }
  const entries = countVerifiableEntries(portalsFile);
  const timeout = verifyTimeoutMs(entries);

  const childEnv = userChildEnv({
    ...coreProfileEnv(root),
    CAREER_OPS_PORTALS: portalsFile,
  });

  const { stdout, error } = await new Promise<{ stdout: string; error: string | null }>((resolve) => {
    execFile(
      process.execPath,
      [verifyPortals],
      { cwd: resolveCodeRoot(process.cwd(), process.env), env: childEnv, timeout, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (e, out, err) => {
        const stdout = out || "";
        if (!e && stdout.trim()) return resolve({ stdout, error: null });

        const how = !e
          ? "no output"
          : typeof e.code === "string"
            ? e.code
            : e.killed
              ? `timed out after ${Math.round(timeout / 1000)}s checking ${entries} portals; run node verify-portals.mjs to check them all`
              : e.signal
                ? `killed by ${e.signal}`
                : `exit code ${e.code}`;

        if (e && (e.killed || e.signal || typeof e.code === "string")) return resolve({ stdout, error: how });

        const lines = (err || "").split("\n").filter((l) => l.trim() && !/^Node\.js v\d/.test(l));
        const why =
          lines.findLast((l) => l.startsWith("verify-portals failed:")) ?? lines.find((l) => /^\w*Error\b/.test(l));
        const said = lines.pop()?.trim();
        resolve({ stdout, error: why?.trim() || (said ? `${how}: ${said}` : how) });
      },
    );
  });
  if (error) {
    await recordErrorLog({
      username,
      ip,
      source: "portals-verify",
      method: "GET",
      path: "/api/portals/verify",
      status: 500,
      error: new Error(error),
    });
    return Response.json({ available: false, configured: false, companies: [], error });
  }

  const companies: { name: string; status: string; detail: string }[] = [];
  for (const line of stdout.split("\n")) {
    const m = line.match(/^\s*(✅|🟡|❌|➖)\s+(.+?)\s+[—–-]\s+(.*)$/);
    if (m) companies.push({ name: m[2].trim(), status: STATUS[m[1]] ?? "unknown", detail: m[3].trim() });
  }
  return Response.json({ available: true, configured: true, companies });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, (user) => _GETImpl(req, user));
}
