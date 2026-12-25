import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordErrorLog } from "@/lib/error-logger";
import { hasPermission } from "@/lib/auth-rbac";
import { isMysqlEnabled } from "@/lib/mysql-db";
import { isU3Enabled } from "@/lib/u3-storage";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";
import { listWebhookProfiles } from "@/lib/webhook-profiles-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!hasPermission(user, "admin.storage_telemetry.read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const webhookStatus = await listWebhookProfiles(user.username);
      return NextResponse.json(
        {
          storage: {
            mysqlEnabled: isMysqlEnabled(),
            u3Enabled: isU3Enabled(),
          },
          webhookProfiles: {
            source: webhookStatus.source,
            count: webhookStatus.profiles.length,
            pendingMysqlSync: webhookStatus.pendingMysqlSync,
            pendingU3Sync: webhookStatus.pendingU3Sync,
          },
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    } catch (err) {
      void recordErrorLog({ username: user.username, source: "api-admin-storage-status", method: "GET", path: "/api/admin/storage-status", status: 500, error: err });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not load storage status." },
        { status: 500 },
      );
    }
  });
}
