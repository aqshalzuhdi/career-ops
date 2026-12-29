import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { getReplicationLagSummary } from "@/lib/replication-outbox";
import { listServerCommands } from "@/lib/server-control-queue";
import {
  collectLocalServerTelemetry,
  readServerControlConfig,
  toPublicServerControlConfig,
} from "@/lib/server-control-store";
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
      const telemetry = await collectLocalServerTelemetry();
      const config = toPublicServerControlConfig(readServerControlConfig());
      const replication = getReplicationLagSummary();
      const recentCommands = listServerCommands().slice(0, 10);
      return NextResponse.json(
        { telemetry, config, replication, recentCommands },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-overview",
        method: "GET",
        path: "/api/admin/server-control/overview",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not load server overview." },
        { status: 500 },
      );
    }
  });
}
