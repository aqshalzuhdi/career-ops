import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import {
  getActiveRedisProfile,
  mergeServerControlConfigUpdate,
  readServerControlConfig,
  testDatabaseProfileConnection,
  testObjectStorageProfileConnection,
  testRedisProfileConnection,
  toPublicServerControlConfig,
  writeServerControlConfigAtomic,
} from "@/lib/server-control-store";
import {
  downloadServerControlConfigFromU3,
  isU3Enabled,
  uploadServerControlConfigToU3,
} from "@/lib/u3-storage";
import { saveServerControlConfigToMysqlAsync } from "@/lib/server-control-config-mysql";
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
      let cfg = readServerControlConfig();
      if (cfg.databases.length === 0 && cfg.objectStorages.length === 0 && isU3Enabled()) {
        const rawU3 = await downloadServerControlConfigFromU3();
        if (rawU3) {
          try {
            const parsed = JSON.parse(rawU3);
            if (parsed && typeof parsed === "object") {
              writeServerControlConfigAtomic(parsed);
              cfg = readServerControlConfig();
            }
          } catch {
          }
        }
      }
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

      // Live reachability guard when changing Active Primary per segment
      if (updated.activePrimaryDatabaseId && updated.activePrimaryDatabaseId !== current.activePrimaryDatabaseId) {
        const dbProf = updated.databases.find((d) => d.id === updated.activePrimaryDatabaseId);
        if (!dbProf || dbProf.enabled === false) {
          return NextResponse.json({ error: "Target database is disabled and cannot be set as Active Primary." }, { status: 400 });
        }
        const probe = await testDatabaseProfileConnection(dbProf, 6000);
        if (!probe.ok) {
          void recordErrorLog({ username: user.username, source: "api-admin-server-control-config", method: "PUT", path: "/api/admin/server-control/config", status: 400, error: new Error(`Blocked offline DB primary: ${dbProf.id} (${probe.detail})`) });
          return NextResponse.json({ error: `Database "${dbProf.name}" is OFFLINE (${probe.detail}). Cannot set as Active Primary.` }, { status: 400 });
        }
      }
      if (updated.activePrimaryStorageId && updated.activePrimaryStorageId !== current.activePrimaryStorageId) {
        const stProf = updated.objectStorages.find((s) => s.id === updated.activePrimaryStorageId);
        if (!stProf || stProf.enabled === false) {
          return NextResponse.json({ error: "Target object storage is disabled and cannot be set as Active Primary." }, { status: 400 });
        }
        const probe = await testObjectStorageProfileConnection(stProf);
        if (!probe.ok) {
          void recordErrorLog({ username: user.username, source: "api-admin-server-control-config", method: "PUT", path: "/api/admin/server-control/config", status: 400, error: new Error(`Blocked offline Storage primary: ${stProf.id} (${probe.detail})`) });
          return NextResponse.json({ error: `Object Storage "${stProf.name}" is OFFLINE (${probe.detail}). Cannot set as Active Primary.` }, { status: 400 });
        }
      }
      if (updated.activePrimaryRedisId && updated.activePrimaryRedisId !== current.activePrimaryRedisId) {
        const activeRd = getActiveRedisProfile(updated);
        if (!activeRd || activeRd.enabled === false) {
          return NextResponse.json({ error: "Target Redis profile is disabled and cannot be set as Active Primary." }, { status: 400 });
        }
        const probe = await testRedisProfileConnection(activeRd, 5000);
        if (!probe.ok) {
          void recordErrorLog({ username: user.username, source: "api-admin-server-control-config", method: "PUT", path: "/api/admin/server-control/config", status: 400, error: new Error(`Blocked offline Redis primary: ${updated.activePrimaryRedisId} (${probe.detail})`) });
          return NextResponse.json({ error: `Redis "${updated.activePrimaryRedisId}" is OFFLINE (${probe.detail}). Cannot set as Active Primary.` }, { status: 400 });
        }
      }

      writeServerControlConfigAtomic(updated);
      void saveServerControlConfigToMysqlAsync(updated);
      const u3Mirrored = isU3Enabled()
        ? await uploadServerControlConfigToU3(`${JSON.stringify(updated, null, 2)}\n`)
        : false;
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "PUT",
        path: "/api/admin/server-control/config",
        status: 200,
        detail: `updated server control config (u3Mirrored=${u3Mirrored})`,
      });
      return NextResponse.json({
        ...toPublicServerControlConfig(updated),
        u3Mirrored,
      });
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
