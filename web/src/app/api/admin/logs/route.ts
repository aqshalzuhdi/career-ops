import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog, clearTrafficLogs, readTrafficLogs } from "@/lib/auth-rbac";
import { getClientIpFromRequest } from "@/lib/user-context";
import { withApiAuth } from "@/lib/user-context";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    () => {
      const limitParam = Number(req.nextUrl.searchParams.get("limit") || "200");
      const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 1000) : 200;
      return NextResponse.json({ logs: readTrafficLogs(limit) });
    },
    "admin_traffic",
  );
}

export async function DELETE(req: NextRequest) {
  return withApiAuth(
    req,
    (user) => {
      clearTrafficLogs();
      appendTrafficLog({
        username: user?.username || "admin",
        ip: getClientIpFromRequest(req),
        category: "ADMIN",
        method: "DELETE",
        path: "/api/admin/logs",
        status: 200,
        detail: "Cleared traffic logs",
      });
      return NextResponse.json({ ok: true });
    },
    "admin_traffic",
  );
}
