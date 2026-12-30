import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import {
  getReplicationLagSummaryAsync,
  listReplicationEventsAsync,
} from "@/lib/replication-outbox";
import { enqueueServerCommandAsync } from "@/lib/server-control-queue";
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
      const summary = await getReplicationLagSummaryAsync();
      const recentEvents = await listReplicationEventsAsync(50);
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "GET",
        path: "/api/admin/server-control/replication",
        status: 200,
        detail: `read replication outbox (pending=${summary.pending})`,
      });
      return NextResponse.json(
        { summary, recentEvents },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-replication",
        method: "GET",
        path: "/api/admin/server-control/replication",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not load replication status." },
        { status: 500 },
      );
    }
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_sync.execute")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const body = (await req.json().catch(() => ({}))) as { targetNodeId?: string };
      const command = await enqueueServerCommandAsync({
        action: "replication.catch_up",
        targetNodeId: body.targetNodeId || "all",
        requestedBy: user.username,
      });
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "POST",
        path: "/api/admin/server-control/replication",
        status: 200,
        detail: `replication.catch_up -> ${command.targetNodeId}`,
      });
      return NextResponse.json({ command });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-replication",
        method: "POST",
        path: "/api/admin/server-control/replication",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not queue replication catch-up." },
        { status: 500 },
      );
    }
  });
}
