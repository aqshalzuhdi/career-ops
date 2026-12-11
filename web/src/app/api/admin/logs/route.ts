import { NextResponse, type NextRequest } from "next/server";
import { clearTrafficLogs, readTrafficLogs } from "@/lib/auth-rbac";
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
    () => {
      clearTrafficLogs();
      return NextResponse.json({ ok: true });
    },
    "admin_traffic",
  );
}
