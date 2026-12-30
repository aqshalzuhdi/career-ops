import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { readSafeLogTail, type AllowedLogKey } from "@/lib/safe-log-reader";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseLogKey(raw: string | null): AllowedLogKey {
  if (
    raw === "cloudflared" ||
    raw === "co_sync" ||
    raw === "agent" ||
    raw === "worker" ||
    raw === "scheduler" ||
    raw === "watchdog" ||
    raw === "failover"
  ) return raw;
  return "co";
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_logs.read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const key = parseLogKey(req.nextUrl.searchParams.get("log"));
      const lines = Number(req.nextUrl.searchParams.get("lines") || 120);
      const payload = readSafeLogTail(key, lines);
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "GET",
        path: "/api/admin/server-control/logs",
        status: 200,
        detail: `read log=${key} lines=${payload.lines.length}`,
      });
      return NextResponse.json(payload, {
        headers: { "Cache-Control": "no-store" },
      });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-logs",
        method: "GET",
        path: "/api/admin/server-control/logs",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not read log." },
        { status: 500 },
      );
    }
  });
}
