import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog, clearTrafficLogs, readTrafficLogs } from "@/lib/auth-rbac";
import { getClientIpFromRequest } from "@/lib/user-context";
import { withApiAuth } from "@/lib/user-context";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async () => {
      const limitParam = Number(req.nextUrl.searchParams.get("limit") || "500");
      const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 2000) : 500;
      return NextResponse.json({ logs: await readTrafficLogs(limit) });
    },
    "admin_traffic",
  );
}

export async function DELETE(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      await clearTrafficLogs();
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
