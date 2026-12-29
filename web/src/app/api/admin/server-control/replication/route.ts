import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import {
  getReplicationLagSummary,
  readReplicationOutbox,
} from "@/lib/replication-outbox";
import { enqueueServerCommand } from "@/lib/server-control-queue";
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
    const summary = getReplicationLagSummary();
    const recentEvents = readReplicationOutbox().events.slice(-50).reverse();
    return NextResponse.json(
      { summary, recentEvents },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_sync.execute")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const body = (await req.json().catch(() => ({}))) as { targetNodeId?: string };
    const command = enqueueServerCommand({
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
  });
}
