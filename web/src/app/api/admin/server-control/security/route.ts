import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { collectSecurityHygieneSnapshot } from "@/lib/server-control-security";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_panel.read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const custom = req.nextUrl.searchParams.get("url");
      const snapshot = await collectSecurityHygieneSnapshot(custom ? [custom] : []);
      return NextResponse.json(snapshot, { headers: { "Cache-Control": "no-store" } });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-security",
        method: "GET",
        path: "/api/admin/server-control/security",
        status: 500,
        error: err,
      });
      return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to check security hygiene." }, { status: 500 });
    }
  });
}
