import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import {
  readServerControlConfig,
  testDatabaseProfileConnection,
  testObjectStorageProfileConnection,
  testRedisProfileConnection,
} from "@/lib/server-control-store";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_panel.read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const body = (await req.json().catch(() => ({}))) as { type?: string; id?: string };
      const cfg = readServerControlConfig();

      if (body.type === "redis") {
        const result = await testRedisProfileConnection(cfg.redis);
        return NextResponse.json(result);
      }

      if (body.type === "database") {
        const db = cfg.databases.find((item) => item.id === body.id);
        if (!db) return NextResponse.json({ error: "Database profile not found." }, { status: 404 });
        const result = await testDatabaseProfileConnection(db);
        return NextResponse.json(result);
      }

      if (body.type === "object_storage") {
        const st = cfg.objectStorages.find((item) => item.id === body.id);
        if (!st) return NextResponse.json({ error: "Object storage profile not found." }, { status: 404 });
        const result = await testObjectStorageProfileConnection(st);
        return NextResponse.json(result);
      }

      return NextResponse.json({ error: "Invalid test type." }, { status: 400 });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-test",
        method: "POST",
        path: "/api/admin/server-control/test",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Connection test failed." },
        { status: 500 },
      );
    }
  });
}
