import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { getActiveMysqlSource } from "@/lib/mysql-db";
import { redisCacheGet, redisCacheSet } from "@/lib/redis-cache";
import { getActiveStorageSource, syncServerControlConfigFromU3IfStale } from "@/lib/u3-storage";
import { getReplicationLagSummary } from "@/lib/replication-outbox";
import { listServerCommandsAsync } from "@/lib/server-control-queue";
import {
  collectLocalServerTelemetry,
  readServerControlConfig,
  saveLocalNodeSnapshot,
  toPublicServerControlConfig,
  type LocalTelemetrySnapshot,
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
      let telemetry: LocalTelemetrySnapshot | null = null;
      let cacheHit = false;
      const cached = await redisCacheGet("server_overview_telemetry");
      if (cached) {
        try {
          telemetry = JSON.parse(cached) as LocalTelemetrySnapshot;
          cacheHit = true;
        } catch {
        }
      }
      if (!telemetry) {
        const rawCfg = readServerControlConfig();
        telemetry = await collectLocalServerTelemetry(rawCfg);
        void saveLocalNodeSnapshot(rawCfg, telemetry);
        void redisCacheSet("server_overview_telemetry", JSON.stringify(telemetry), 15);
      }
      const config = toPublicServerControlConfig(readServerControlConfig());
      const replication = getReplicationLagSummary();
      const recentCommands = (await listServerCommandsAsync()).slice(0, 10);
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "GET",
        path: "/api/admin/server-control/overview",
        status: 200,
        detail: `host=${telemetry.hostname} cacheHit=${cacheHit}`,
      });
      void syncServerControlConfigFromU3IfStale();
      const activeMysqlSource = getActiveMysqlSource();
      const activeStorageSource = getActiveStorageSource();
      return NextResponse.json(
        { telemetry, cacheHit, config, replication, recentCommands, activeMysqlSource, activeStorageSource },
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
