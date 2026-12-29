import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import {
  mergeServerControlConfigUpdate,
  readServerControlConfig,
  toPublicServerControlConfig,
  writeServerControlConfigAtomic,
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
      const cfg = readServerControlConfig();
      return NextResponse.json(toPublicServerControlConfig(cfg), {
        headers: { "Cache-Control": "no-store" },
      });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-config",
        method: "GET",
        path: "/api/admin/server-control/config",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not load server control config." },
        { status: 500 },
      );
    }
  });
}

export async function PUT(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_master.manage")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const current = readServerControlConfig();
      const updated = mergeServerControlConfigUpdate(current, body, user.username);
      writeServerControlConfigAtomic(updated);
      return NextResponse.json(toPublicServerControlConfig(updated));
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-config",
        method: "PUT",
        path: "/api/admin/server-control/config",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not save server control config." },
        { status: 500 },
      );
    }
  });
}
