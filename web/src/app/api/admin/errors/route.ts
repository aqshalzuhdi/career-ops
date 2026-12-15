import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog } from "@/lib/auth-rbac";
import { clearErrorLogs, readErrorLogs } from "@/lib/error-logger";
import { flushMysqlSpool } from "@/lib/mysql-spool";
import { getClientIpFromRequest, withApiAuth } from "@/lib/user-context";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async () => {
      const sp = req.nextUrl.searchParams;
      const page = Number(sp.get("page") || "1");
      const pageSize = Number(sp.get("pageSize") || sp.get("limit") || "10");
      const q = sp.get("q") || "";
      const source = sp.get("source") || "";
      const requestId = sp.get("requestId") || "";
      const result = await readErrorLogs({ page, pageSize, q, source, requestId });
      return NextResponse.json(result);
    },
    "admin.traffic.read",
  );
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async () => {
      const body = await req.json().catch(() => ({}));
      if (body?.action === "flush_spool") {
        const res = await flushMysqlSpool();
        return NextResponse.json({ ok: true, ...res });
      }
      return NextResponse.json({ error: "Aksi tidak dikenal." }, { status: 400 });
    },
    "admin.traffic.read",
  );
}

export async function DELETE(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      await clearErrorLogs();
      appendTrafficLog({
        username: user?.username || "admin",
        ip: getClientIpFromRequest(req),
        category: "ADMIN",
        method: "DELETE",
        path: "/api/admin/errors",
        status: 200,
        detail: "Cleared error trace logs",
      });
      return NextResponse.json({ ok: true });
    },
    "admin.traffic.delete",
  );
}
