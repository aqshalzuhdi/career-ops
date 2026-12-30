import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { type NextRequest } from "next/server";
import { appendTrafficLog, authenticateCookie } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { getClientIpFromRequest } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function readVersion(): string {
  const candidates = [path.join(process.cwd(), "..", "VERSION"), path.join(process.cwd(), "VERSION")];
  for (const p of candidates) {
    try {

      const v = fs.readFileSync(/* turbopackIgnore: true */ p, "utf8").split(/\s+/)[0].trim();
      if (v) return v;
    } catch {
      
    }
  }
  return "";
}

function shortSha(): Promise<string> {

  return new Promise((resolve) => {
    execFile("git", ["rev-parse", "--short", "HEAD"], { cwd: process.cwd(), windowsHide: true }, (err, out) =>
      resolve(err ? "" : out.toString().trim()),
    );
  });
}

function webVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
    return typeof pkg.version === "string" ? pkg.version : "";
  } catch {
    return "";
  }
}

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  const coreVersion = readVersion();
  const web = webVersion();
  const m = coreVersion.match(/-(rc|beta|alpha|next)\b/i);

  const channel = m ? m[1].toLowerCase() : web && /^0\./.test(web) ? "alpha" : "stable";
  const version = web ? `web ${web}` : coreVersion;
  const sid = req.cookies.get("cops_sid")?.value;
  let user = null;
  if (sid) {
    try {
      user = await authenticateCookie(sid);
    } catch (err) {
      void recordErrorLog({
        username: "anonymous",
        ip: getClientIpFromRequest(req),
        source: "api-version-auth",
        method: "GET",
        path: "/api/version",
        status: 200,
        error: err instanceof Error ? err : new Error(String(err)),
      });
    }
  }
  appendTrafficLog({
    username: user?.username || "anonymous",
    ip: getClientIpFromRequest(req),
    category: "API",
    method: "GET",
    path: "/api/version",
    status: 200,
    durationMs: Date.now() - startedAt,
    userAgent: req.headers.get("user-agent") || "",
    detail: "GET /api/version (200)",
  });
  return Response.json({ version, coreVersion, channel, sha: await shortSha() });
}
