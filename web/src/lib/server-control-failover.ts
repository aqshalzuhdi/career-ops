import mysql, { type RowDataPacket } from "mysql2/promise";
import { appendTrafficLog } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { sendAlertNotification } from "@/lib/server-control-alerts";
import {
  buildMysqlSslOptions,
  decryptServerSecret,
  readServerControlConfig,
  testDatabaseProfileConnection,
  testObjectStorageProfileConnection,
  testRedisProfileConnection,
  writeServerControlConfigAtomic,
  type DatabaseProfile,
} from "@/lib/server-control-store";
import { isU3Enabled, uploadServerControlConfigToU3 } from "@/lib/u3-storage";

export type FailoverKind = "database" | "object_storage" | "redis";

export interface AutoFailoverResult {
  switched: boolean;
  kind: FailoverKind;
  fromId: string;
  toId: string | null;
  reason: string;
}

const FAILOVER_CONSECUTIVE_THRESHOLD = 2;
const FAILOVER_THROTTLE_MS = 60_000;

const lastFailoverAttempt = new Map<string, number>();
const consecutiveFailures = new Map<string, number>();

export function resetFailoverFailures(kind: FailoverKind, profileId: string): void {
  if (!profileId) return;
  consecutiveFailures.delete(`${kind}:${profileId}`);
}

async function verifyMysqlCandidateHasUsers(profile: DatabaseProfile): Promise<boolean> {
  if (profile.engine !== "mysql" || !profile.host || !profile.database) return false;
  let conn: mysql.Connection | null = null;
  try {
    const password = decryptServerSecret(profile.secretEnc);
    const sslOpts = buildMysqlSslOptions(profile.sslMode, profile.caCertPemEnc);
    conn = await mysql.createConnection({
      host: profile.host,
      port: profile.port || 3306,
      user: profile.username,
      password,
      database: profile.database,
      connectTimeout: 8000,
      ...(sslOpts ? { ssl: sslOpts } : {}),
    });
    const [rows] = await conn.query<RowDataPacket[]>("SELECT COUNT(*) AS cnt FROM co_users");
    const count = Number(Array.isArray(rows) && rows[0] ? rows[0].cnt : 0);
    return Number.isFinite(count) && count > 0;
  } catch (err) {
    void recordErrorLog({
      source: "server-control-auto-failover",
      error: err instanceof Error ? err : new Error(String(err)),
      context: { kind: "database", candidateId: profile.id, check: "co_users_count" },
    });
    return false;
  } finally {
    if (conn) {
      await conn.end().catch(() => {});
    }
  }
}

export async function tryAutoFailoverPrimary(
  kind: FailoverKind,
  failedId: string,
  errorReason: string,
): Promise<AutoFailoverResult> {
  const key = `${kind}:${failedId}`;
  const failCount = (consecutiveFailures.get(key) || 0) + 1;
  consecutiveFailures.set(key, failCount);

  // Require at least 2 consecutive failures before failing over to avoid transient spikes
  if (failCount < FAILOVER_CONSECUTIVE_THRESHOLD) {
    return { switched: false, kind, fromId: failedId, toId: null, reason: "awaiting_confirmation" };
  }

  const now = Date.now();
  const prev = lastFailoverAttempt.get(key) || 0;
  // Throttle failover probes to once per 60 seconds per profile
  if (now - prev < FAILOVER_THROTTLE_MS) {
    return { switched: false, kind, fromId: failedId, toId: null, reason: "throttled" };
  }
  lastFailoverAttempt.set(key, now);

  void recordErrorLog({
    source: "server-control-auto-failover",
    error: new Error(`Primary ${kind} (${failedId}) failed ${failCount}x consecutively: ${errorReason}`),
    context: { kind, failedId, failCount },
  });

  const cfg = readServerControlConfig();
  let chosenId: string | null = null;

  if (kind === "database") {
    const failedProfile = (cfg.databases || []).find((d) => d.id === failedId);
    const targetEngine = failedProfile?.engine || "mysql";
    // Only fail over to enabled profiles matching the exact same engine (e.g. mysql -> mysql)
    const candidates = (cfg.databases || []).filter(
      (d) => d.enabled && d.id !== failedId && d.engine === targetEngine,
    );
    for (const c of candidates) {
      const probe = await testDatabaseProfileConnection(c);
      if (!probe.ok) continue;
      if (c.engine === "mysql") {
        const hasUsers = await verifyMysqlCandidateHasUsers(c);
        if (!hasUsers) continue;
      }
      cfg.activePrimaryDatabaseId = c.id;
      chosenId = c.id;
      break;
    }
  } else if (kind === "object_storage") {
    const candidates = (cfg.objectStorages || []).filter(
      (s) => s.enabled && s.id !== failedId,
    );
    for (const c of candidates) {
      const probe = await testObjectStorageProfileConnection(c);
      if (probe.ok) {
        cfg.activePrimaryStorageId = c.id;
        chosenId = c.id;
        break;
      }
    }
  } else if (kind === "redis") {
    const candidates = (cfg.redisProfiles || []).filter(
      (r) => r.enabled && r.id !== failedId,
    );
    for (const c of candidates) {
      const probe = await testRedisProfileConnection(c);
      if (probe.ok) {
        cfg.activePrimaryRedisId = c.id;
        chosenId = c.id;
        break;
      }
    }
  }

  if (chosenId) {
    consecutiveFailures.delete(key);
    cfg.updatedAt = new Date().toISOString();
    cfg.updatedBy = "auto-failover";
    writeServerControlConfigAtomic(cfg);
    if (isU3Enabled()) {
      void uploadServerControlConfigToU3(JSON.stringify(cfg));
    }
    void appendTrafficLog({
      username: "system",
      category: "ADMIN",
      method: "AUTO",
      path: `/internal/failover/${kind}`,
      status: 200,
      detail: `auto_failover ${kind} ${failedId} -> ${chosenId} failCount=${failCount} reason=${errorReason.slice(0, 120)}`,
    });
    void sendAlertNotification({
      severity: "warn",
      eventKey: `auto_failover:${kind}:${chosenId}`,
      title: `Auto-Failover ${kind}: ${failedId} -> ${chosenId}`,
      message: `Primary ${kind} (${failedId}) errored ${failCount}x consecutively (${errorReason.slice(0, 180)}). Automatically switched to healthy standby ${chosenId}.`,
    });
    return { switched: true, kind, fromId: failedId, toId: chosenId, reason: "switched" };
  }

  void sendAlertNotification({
    severity: "critical",
    eventKey: `auto_failover_none:${kind}:${failedId}`,
    title: `No Healthy Fallback for ${kind} (${failedId})`,
    message: `Primary ${kind} (${failedId}) failed ${failCount}x consecutively (${errorReason.slice(0, 180)}) and no other active compatible profile is available.`,
  });
  return { switched: false, kind, fromId: failedId, toId: null, reason: "no_healthy_fallback" };
}
