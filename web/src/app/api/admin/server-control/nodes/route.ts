import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { loadClusterFleetSnapshots, readServerControlConfig } from "@/lib/server-control-store";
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
      const cfg = readServerControlConfig();
      const fleet = await loadClusterFleetSnapshots(cfg);
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "GET",
        path: "/api/admin/server-control/nodes",
        status: 200,
        detail: `read fleet nodes (count=${fleet.length})`,
      });
      return NextResponse.json(
        { fleet, checkedAt: new Date().toISOString() },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-nodes",
        method: "GET",
        path: "/api/admin/server-control/nodes",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not load cluster fleet status." },
        { status: 500 },
      );
    }
  });
}
