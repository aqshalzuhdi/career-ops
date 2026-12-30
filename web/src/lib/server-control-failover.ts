import { appendTrafficLog } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { sendAlertNotification } from "@/lib/server-control-alerts";
import {
  readServerControlConfig,
  testDatabaseProfileConnection,
  testObjectStorageProfileConnection,
  testRedisProfileConnection,
  writeServerControlConfigAtomic,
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

const lastFailoverAttempt = new Map<string, number>();

export async function tryAutoFailoverPrimary(
  kind: FailoverKind,
  failedId: string,
  errorReason: string,
): Promise<AutoFailoverResult> {
  const key = `${kind}:${failedId}`;
  const now = Date.now();
  const prev = lastFailoverAttempt.get(key) || 0;
  // Throttle failover probes to once per 60 seconds per profile
  if (now - prev < 60_000) {
    return { switched: false, kind, fromId: failedId, toId: null, reason: "throttled" };
  }
  lastFailoverAttempt.set(key, now);

  void recordErrorLog({
    source: "server-control-auto-failover",
    error: new Error(`Primary ${kind} (${failedId}) failed: ${errorReason}`),
    context: { kind, failedId },
  });

  const cfg = readServerControlConfig();
  let chosenId: string | null = null;

  if (kind === "database") {
    const candidates = (cfg.databases || []).filter(
      (d) => d.enabled && d.id !== failedId,
    );
    for (const c of candidates) {
      const probe = await testDatabaseProfileConnection(c);
      if (probe.ok) {
        cfg.activePrimaryDatabaseId = c.id;
        chosenId = c.id;
        break;
      }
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
      detail: `auto_failover ${kind} ${failedId} -> ${chosenId} reason=${errorReason.slice(0, 120)}`,
    });
    void sendAlertNotification({
      severity: "warn",
      eventKey: `auto_failover:${kind}:${chosenId}`,
      title: `Auto-Failover ${kind}: ${failedId} -> ${chosenId}`,
      message: `Primary ${kind} (${failedId}) errored (${errorReason.slice(0, 180)}). Automatically switched to healthy standby ${chosenId}.`,
    });
    return { switched: true, kind, fromId: failedId, toId: chosenId, reason: "switched" };
  }

  void sendAlertNotification({
    severity: "critical",
    eventKey: `auto_failover_none:${kind}:${failedId}`,
    title: `No Healthy Fallback for ${kind} (${failedId})`,
    message: `Primary ${kind} (${failedId}) failed (${errorReason.slice(0, 180)}) and no other active healthy profile is available.`,
  });
  return { switched: false, kind, fromId: failedId, toId: null, reason: "no_healthy_fallback" };
}
