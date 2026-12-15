import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog, clearTrafficLogs, readTrafficLogs } from "@/lib/auth-rbac";
import { getClientIpFromRequest } from "@/lib/user-context";
import { withApiAuth } from "@/lib/user-context";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async () => {
      const sp = req.nextUrl.searchParams;
      const pageParam = Number(sp.get("page") || "1");
      const sizeParam = Number(sp.get("pageSize") || sp.get("limit") || "10");
      const page = Number.isFinite(pageParam) && pageParam > 0 ? Math.floor(pageParam) : 1;
      const pageSize = Number.isFinite(sizeParam) && sizeParam > 0 ? Math.min(Math.floor(sizeParam), 200) : 10;
      const result = await readTrafficLogs({
        page,
        pageSize,
        q: sp.get("q") || "",
        category: sp.get("category") || "ALL",
        method: sp.get("method") || "ALL",
      });
      return NextResponse.json(result);
    },
    "admin.traffic.read",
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
    "admin.traffic.delete",
  );
}
