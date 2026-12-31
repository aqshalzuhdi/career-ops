import os from "node:os";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { getActiveMysqlSource } from "@/lib/mysql-db";
import { redisCacheGet, redisCacheSet } from "@/lib/redis-cache";
import { getActiveStorageSource, syncServerControlConfigFromU3IfStale } from "@/lib/u3-storage";
import { getReplicationLagSummary } from "@/lib/replication-outbox";
import { evaluateConnectivityAlerts, evaluateTelemetryAlerts } from "@/lib/server-control-alerts";
import { resetFailoverFailures, tryAutoFailoverPrimary } from "@/lib/server-control-failover";
import { listServerCommandsAsync } from "@/lib/server-control-queue";
import {
  collectLocalServerTelemetry,
  readServerControlConfig,
  resolveCurrentNodeId,
  saveLocalNodeSnapshot,
  toPublicServerControlConfig,
  type LocalTelemetrySnapshot,
} from "@/lib/server-control-store";
import fs from "node:fs";
import path from "node:path";
import { readServerControlConfigFromMysqlAsync } from "@/lib/server-control-config-mysql";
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
      const rawCfg = readServerControlConfig();
      const currentNodeId = resolveCurrentNodeId(rawCfg, os.hostname());
      const cacheKey = `server_overview_telemetry:${currentNodeId}`;
      let telemetry: LocalTelemetrySnapshot | null = null;
      let cacheHit = false;
      const cached = await redisCacheGet(cacheKey);
      if (cached) {
        try {
          telemetry = JSON.parse(cached) as LocalTelemetrySnapshot;
          cacheHit = true;
        } catch (parseErr) {
          void recordErrorLog({ username: user.username, source: "api-admin-server-control-overview", method: "GET", path: "/api/admin/server-control/overview", status: 200, error: parseErr });
        }
      }
      if (!telemetry) {
        telemetry = await collectLocalServerTelemetry(rawCfg);
        void saveLocalNodeSnapshot(rawCfg, telemetry);
        void redisCacheSet(cacheKey, JSON.stringify(telemetry), 15);
        void evaluateTelemetryAlerts(currentNodeId, telemetry);
        const offlineNodes = telemetry.nodeProbes.filter((n) => !n.ok).map((n) => n.id);
        const offlineDatabases = telemetry.profileProbes.filter((p) => p.kind === "database" && !p.ok).map((p) => p.id);
        if (offlineNodes.length > 0 || offlineDatabases.length > 0) {
          void evaluateConnectivityAlerts({ offlineNodes, offlineDatabases });
        }
        const activeDbId = rawCfg.activePrimaryDatabaseId;
        if (activeDbId) {
          if (offlineDatabases.includes(activeDbId)) {
            const failedProbe = telemetry.profileProbes.find((p) => p.id === activeDbId);
            void tryAutoFailoverPrimary("database", activeDbId, failedProbe?.detail || "unreachable");
          } else if (telemetry.profileProbes.some((p) => p.kind === "database" && p.id === activeDbId && p.ok)) {
            resetFailoverFailures("database", activeDbId);
          }
        }
        const activeStorageId = rawCfg.activePrimaryStorageId;
        if (activeStorageId) {
          if (telemetry.profileProbes.some((p) => p.kind === "object_storage" && p.id === activeStorageId && !p.ok)) {
            const failedProbe = telemetry.profileProbes.find((p) => p.id === activeStorageId);
            void tryAutoFailoverPrimary("object_storage", activeStorageId, failedProbe?.detail || "unreachable");
          } else if (telemetry.profileProbes.some((p) => p.kind === "object_storage" && p.id === activeStorageId && p.ok)) {
            resetFailoverFailures("object_storage", activeStorageId);
          }
        }
        const activeRedisId = rawCfg.activePrimaryRedisId;
        if (activeRedisId) {
          if (telemetry.profileProbes.some((p) => p.kind === "redis" && p.id === activeRedisId && !p.ok)) {
            const failedProbe = telemetry.profileProbes.find((p) => p.id === activeRedisId);
            void tryAutoFailoverPrimary("redis", activeRedisId, failedProbe?.detail || "unreachable");
          } else if (telemetry.profileProbes.some((p) => p.kind === "redis" && p.id === activeRedisId && p.ok)) {
            resetFailoverFailures("redis", activeRedisId);
          }
        }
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
      let replicationStatusByDb: Record<string, unknown> = {};
      try {
        const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
        const repStatusPath = path.join(dataRoot, ".career-ops-web", "db-replication-status.json");
        if (fs.existsSync(repStatusPath)) {
          const parsed = JSON.parse(fs.readFileSync(repStatusPath, "utf8"));
          if (parsed && typeof parsed === "object") replicationStatusByDb = parsed;
        }
      } catch {
        // Non-fatal status read error.
      }
      void readServerControlConfigFromMysqlAsync();
      return NextResponse.json(
        { telemetry, cacheHit, config, replication, recentCommands, activeMysqlSource, activeStorageSource, replicationStatusByDb },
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
