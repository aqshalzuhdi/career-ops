import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { recordErrorLog } from "@/lib/error-logger";
import { sanitizeCronFiles, type NodeCronFile } from "@/lib/server-control-ssh";
import { getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { downloadNodeTelemetryFromU3, isU3Enabled, uploadNodeTelemetryToU3 } from "@/lib/u3-storage";

export type NodeRole = "primary" | "failover" | "lb_member";
export type DbEngine = "mysql" | "postgresql";
export type DbSslMode = "disabled" | "required" | "verify_ca" | "verify_identity";
export type DbRole = "primary" | "replica" | "standby";
export type ReplicationMode = "off" | "backup_only" | "async_replica";
export type ObjectStorageProvider = "u3" | "s3" | "r2" | "minio";
export type SotTier = "mysql" | "postgresql" | "u3" | "local";
export type FailoverMode = "active_passive" | "load_balancer";

export type NodeAuthMode = "token" | "unauthenticated";

export interface ServerNodeProfile {
  id: string;
  name: string;
  role: NodeRole;
  host: string;
  egressIp: string;
  region: string;
  healthUrl: string;
  tunnelEnabled: boolean;
  enabled: boolean;
  notes: string;
  authMode?: NodeAuthMode;
  agentTokenEnc?: string;
  agentTokenHash?: string;
  agentTokenPreview?: string;
  lastSeenAt?: string;
  agentVersion?: string;
  tunnelTarget?: string;
  cfTunnelTokenEnc?: string;
  cfTunnelTokenPreview?: string;
  cronFiles?: NodeCronFile[];
  gitRepoUrl?: string;
  gitRepoBranch?: string;
  ssh?: NodeSshConfig;
}

export interface NodeSshConfig {
  host: string;
  port: number;
  user: string;
  authType: "key" | "password";
  secretEnc?: string;
}

export interface PublicNodeSshConfig extends Omit<NodeSshConfig, "secretEnc"> {
  hasSecret: boolean;
}

export interface RedisProfile extends RedisCacheConfig {
  id: string;
  name: string;
  role: "primary" | "replica" | "standby";
}

export interface PublicRedisProfile extends Omit<RedisProfile, "secretEnc"> {
  hasSecret: boolean;
}

export interface PublicServerNodeProfile extends Omit<ServerNodeProfile, "agentTokenEnc" | "agentTokenHash" | "cfTunnelTokenEnc" | "ssh"> {
  hasAgentToken: boolean;
  hasCfTunnelToken: boolean;
  ssh?: PublicNodeSshConfig;
}

export interface DatabaseProfile {
  id: string;
  name: string;
  engine: DbEngine;
  host: string;
  port: number;
  database: string;
  username: string;
  secretEnc?: string;
  sslMode: DbSslMode;
  caCertPemEnc?: string;
  poolSize: number;
  role: DbRole;
  replicationMode: ReplicationMode;
  enabled: boolean;
}

export interface ObjectStorageProfile {
  id: string;
  name: string;
  provider: ObjectStorageProvider;
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyEnc?: string;
  secretKeyEnc?: string;
  role: "primary" | "backup";
  enabled: boolean;
}

export interface RedisCacheConfig {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  secretEnc?: string;
  tls: boolean;
  keyPrefix: string;
  defaultTtlSeconds: number;
  failOpen: boolean;
}

export interface TunnelFailoverConfig {
  enabled: boolean;
  activeNodeId: string;
  failoverMode: FailoverMode;
  healthCheckIntervalSec: number;
  autoFailover: boolean;
  cfZoneId: string;
  cfRecordName: string;
  cfApiTokenEnc?: string;
  cfTunnelTokenEnc?: string;
}

export interface SotPriorityEntry {
  tier: SotTier;
  profileId?: string;
  enabled: boolean;
}

export interface SchedulerPolicyConfig {
  globalPaused: boolean;
  disabledJobIds: string[];
  backupIntervalMinutes: number;
  replicationIntervalSec: number;
}

export interface GitRepoConfig {
  url: string;
  branch: string;
  patEnc?: string;
}

export interface PublicGitRepoConfig {
  url: string;
  branch: string;
  hasPat: boolean;
}

export interface ServerControlConfig {
  version: 1;
  updatedAt: string;
  updatedBy: string;
  nodes: ServerNodeProfile[];
  databases: DatabaseProfile[];
  objectStorages: ObjectStorageProfile[];
  activePrimaryDatabaseId?: string;
  activePrimaryStorageId?: string;
  activePrimaryRedisId?: string;
  redisProfiles?: RedisProfile[];
  redis: RedisCacheConfig;
  tunnel: TunnelFailoverConfig;
  sotPriority: SotPriorityEntry[];
  schedulerPolicy: SchedulerPolicyConfig;
  gitRepo?: GitRepoConfig;
}

export interface PublicDatabaseProfile extends Omit<DatabaseProfile, "secretEnc" | "caCertPemEnc"> {
  hasSecret: boolean;
  hasCaCert: boolean;
}

export interface PublicObjectStorageProfile extends Omit<ObjectStorageProfile, "accessKeyEnc" | "secretKeyEnc"> {
  hasAccessKey: boolean;
  hasSecretKey: boolean;
}

export interface PublicRedisCacheConfig extends Omit<RedisCacheConfig, "secretEnc"> {
  hasSecret: boolean;
}

export interface PublicTunnelFailoverConfig extends Omit<TunnelFailoverConfig, "cfApiTokenEnc" | "cfTunnelTokenEnc"> {
  hasCfApiToken: boolean;
  hasCfTunnelToken: boolean;
}

export interface PublicServerControlConfig {
  version: 1;
  updatedAt: string;
  updatedBy: string;
  activePrimaryDatabaseId?: string;
  activePrimaryStorageId?: string;
  activePrimaryRedisId?: string;
  nodes: PublicServerNodeProfile[];
  databases: PublicDatabaseProfile[];
  objectStorages: PublicObjectStorageProfile[];
  redisProfiles: PublicRedisProfile[];
  redis: PublicRedisCacheConfig;
  tunnel: PublicTunnelFailoverConfig;
  sotPriority: SotPriorityEntry[];
  schedulerPolicy: SchedulerPolicyConfig;
  gitRepo?: PublicGitRepoConfig;
}

export interface ServiceStatusItem {
  name: string;
  label: string;
  running: boolean;
  count: number;
  detail: string;
}

export interface NetworkInterfaceItem {
  name: string;
  family: string;
  address: string;
}

export interface TelemetryHistoryPoint {
  ts: string;
  cpuPct: number;
  memPct: number;
  diskPct: number;
  mysqlRttMs: number;
  rssMb: number;
}

export type DatabaseHealthStatus = "active" | "stale" | "deactive" | "disabled" | "offline";

export interface DatabaseLiveMetrics {
  status: DatabaseHealthStatus;
  role: DbRole;
  storageBytes: number | null;
  tableCount: number | null;
  connections: number | null;
  bytesSent: number | null;
  bytesReceived: number | null;
  uptimeSec: number | null;
  questions: number | null;
  slowQueries: number | null;
  replicationLagSec: number | null;
}

export interface ProfileProbeItem {
  id: string;
  name: string;
  kind: "database" | "object_storage" | "redis";
  target: string;
  ok: boolean;
  latencyMs: number;
  detail: string;
  checkedAt: string;
  metrics?: DatabaseLiveMetrics;
}

export interface NodeProbeItem {
  id: string;
  name: string;
  role: string;
  host: string;
  egressIp: string;
  region: string;
  ok: boolean;
  latencyMs: number | null;
  httpStatus: number | null;
  isCurrentHost: boolean;
  detail: string;
  checkedAt: string;
}

export interface LocalTelemetrySnapshot {
  hostname: string;
  platform: string;
  osType: string;
  osRelease: string;
  arch: string;
  timezone: string;
  uptimeSec: number;
  cpuCount: number;
  cpuModel: string;
  cpuUsagePct: number;
  totalMemBytes: number;
  usedMemBytes: number;
  freeMemBytes: number;
  usedMemPct: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  swapUsedPct: number;
  diskTotalBytes: number;
  diskUsedBytes: number;
  diskFreeBytes: number;
  diskUsedPct: number;
  loadAvg1m: number;
  loadAvg5m: number;
  loadAvg15m: number;
  nodeVersion: string;
  pid: number;
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  externalBytes: number;
  appVersion: string;
  buildLockPresent: boolean;
  mysqlEnabled: boolean;
  u3Enabled: boolean;
  mysqlReachable: boolean;
  mysqlLatencyMs: number | null;
  mysqlTableCount: number | null;
  mysqlVersion: string | null;
  mysqlSizeBytes: number | null;
  mysqlConnections: number | null;
  activeNodeLabel: string | null;
  failoverActive: boolean;
  lastSyncAt: string | null;
  nodeProbes: NodeProbeItem[];
  profileProbes: ProfileProbeItem[];
  services: ServiceStatusItem[];
  networkInterfaces: NetworkInterfaceItem[];
  history: TelemetryHistoryPoint[];
  checkedAt: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  engine: "mysql" | "postgresql" | "s3" | "redis";
  latencyMs: number;
  detail: string;
  warnings?: string[];
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const VALID_SOT_TIERS = new Set<SotTier>(["mysql", "postgresql", "u3", "local"]);

function getDataRoot(): string {
  return process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
}

export function getBootstrapConfigPath(): string {
  return path.join(getDataRoot(), ".career-ops-web", "server-control-config.json");
}

function getVaultKey(): Buffer {
  const raw = (process.env.CAREER_OPS_VAULT_KEY || "").trim();
  if (!raw) {
    throw new Error("CAREER_OPS_VAULT_KEY is required to encrypt or decrypt server secrets.");
  }
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export function encryptServerSecret(plaintext: string): string {
  const value = String(plaintext || "");
  if (!value) return "";
  const key = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptServerSecret(encoded?: string): string {
  if (!encoded || !encoded.startsWith("v1:")) return "";
  const parts = encoded.split(":");
  if (parts.length !== 4) return "";
  const key = getVaultKey();
  const iv = Buffer.from(parts[1], "base64");
  const tag = Buffer.from(parts[2], "base64");
  const ciphertext = Buffer.from(parts[3], "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export function createDefaultServerControlConfig(): ServerControlConfig {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    updatedBy: "system",
    nodes: [
      {
        id: "vps-1",
        name: "VPS 1 (Primary)",
        role: "primary",
        host: "",
        egressIp: "",
        region: "us-dal",
        healthUrl: "http://127.0.0.1:3090/login",
        tunnelEnabled: true,
        enabled: true,
        notes: "",
      },
      {
        id: "vps-2",
        name: "VPS 2 (Failover)",
        role: "failover",
        host: "",
        egressIp: "",
        region: "nl-ams",
        healthUrl: "",
        tunnelEnabled: true,
        enabled: true,
        notes: "",
      },
    ],
    databases: [],
    objectStorages: [],
    redis: {
      enabled: false,
      host: "127.0.0.1",
      port: 6379,
      username: "",
      tls: false,
      keyPrefix: "co:",
      defaultTtlSeconds: 60,
      failOpen: true,
    },
    tunnel: {
      enabled: true,
      activeNodeId: "vps-1",
      failoverMode: "active_passive",
      healthCheckIntervalSec: 60,
      autoFailover: false,
      cfZoneId: "",
      cfRecordName: "career.asal.my.id",
    },
    sotPriority: [
      { tier: "mysql", enabled: true },
      { tier: "postgresql", enabled: false },
      { tier: "u3", enabled: true },
      { tier: "local", enabled: true },
    ],
    schedulerPolicy: {
      globalPaused: false,
      disabledJobIds: [],
      backupIntervalMinutes: 360,
      replicationIntervalSec: 60,
    },
  };
}

export function sanitizeSotPriority(entries: unknown): SotPriorityEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) {
    return createDefaultServerControlConfig().sotPriority;
  }
  const out: SotPriorityEntry[] = [];
  const seen = new Set<string>();
  for (const raw of entries) {
    if (!raw || typeof raw !== "object") continue;
    const rec = raw as Record<string, unknown>;
    const tier = String(rec.tier || "").trim() as SotTier;
    if (!VALID_SOT_TIERS.has(tier)) continue;
    const profileId = typeof rec.profileId === "string" && VALID_ID_RE.test(rec.profileId.trim())
      ? rec.profileId.trim()
      : undefined;
    const dedupeKey = `${tier}:${profileId || ""}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push({
      tier,
      ...(profileId ? { profileId } : {}),
      enabled: rec.enabled !== false,
    });
  }
  return out.length > 0 ? out : createDefaultServerControlConfig().sotPriority;
}

export function toPublicServerControlConfig(config: ServerControlConfig): PublicServerControlConfig {
  return {
    version: 1,
    updatedAt: config.updatedAt,
    updatedBy: config.updatedBy,
    activePrimaryDatabaseId: config.activePrimaryDatabaseId || "",
    activePrimaryStorageId: config.activePrimaryStorageId || "",
    activePrimaryRedisId: config.activePrimaryRedisId || "",
    nodes: config.nodes.map(({ ssh, agentTokenEnc, agentTokenHash, cfTunnelTokenEnc, ...rest }) => ({
      ...rest,
      authMode: rest.authMode === "token" || agentTokenHash || agentTokenEnc ? "token" : "unauthenticated",
      hasAgentToken: Boolean(agentTokenHash || agentTokenEnc),
      hasCfTunnelToken: Boolean(cfTunnelTokenEnc),
      ...(ssh ? { ssh: { host: ssh.host, port: ssh.port, user: ssh.user, authType: ssh.authType, hasSecret: Boolean(ssh.secretEnc) } } : {}),
    })),
    databases: config.databases.map(({ secretEnc, caCertPemEnc, ...rest }) => ({
      ...rest,
      hasSecret: Boolean(secretEnc),
      hasCaCert: Boolean(caCertPemEnc),
    })),
    objectStorages: config.objectStorages.map(({ accessKeyEnc, secretKeyEnc, ...rest }) => ({
      ...rest,
      hasAccessKey: Boolean(accessKeyEnc),
      hasSecretKey: Boolean(secretKeyEnc),
    })),
    redisProfiles: getNormalizedRedisProfiles(config).map(({ secretEnc, ...rest }) => ({
      ...rest,
      hasSecret: Boolean(secretEnc),
    })),
    redis: {
      enabled: config.redis.enabled,
      host: config.redis.host,
      port: config.redis.port,
      username: config.redis.username,
      tls: config.redis.tls,
      keyPrefix: config.redis.keyPrefix,
      defaultTtlSeconds: config.redis.defaultTtlSeconds,
      failOpen: config.redis.failOpen,
      hasSecret: Boolean(config.redis.secretEnc),
    },
    tunnel: {
      enabled: config.tunnel.enabled,
      activeNodeId: config.tunnel.activeNodeId,
      failoverMode: config.tunnel.failoverMode,
      healthCheckIntervalSec: config.tunnel.healthCheckIntervalSec,
      autoFailover: config.tunnel.autoFailover,
      cfZoneId: config.tunnel.cfZoneId,
      cfRecordName: config.tunnel.cfRecordName,
      hasCfApiToken: Boolean(config.tunnel.cfApiTokenEnc),
      hasCfTunnelToken: Boolean(config.tunnel.cfTunnelTokenEnc),
    },
    sotPriority: config.sotPriority,
    schedulerPolicy: config.schedulerPolicy,
    gitRepo: {
      url: config.gitRepo?.url || "https://github.com/aqshalzuhdi/career-ops.git",
      branch: config.gitRepo?.branch || "main",
      hasPat: Boolean(config.gitRepo?.patEnc),
    },
  };
}

export function readServerControlConfig(): ServerControlConfig {
  const filePath = getBootstrapConfigPath();
  if (!fs.existsSync(filePath)) {
    return createDefaultServerControlConfig();
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<ServerControlConfig>;
    const defaults = createDefaultServerControlConfig();
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : defaults.updatedAt,
      updatedBy: typeof parsed.updatedBy === "string" ? parsed.updatedBy : defaults.updatedBy,
      ...(typeof parsed.activePrimaryDatabaseId === "string" && parsed.activePrimaryDatabaseId.trim()
        ? { activePrimaryDatabaseId: parsed.activePrimaryDatabaseId.trim() }
        : {}),
      ...(typeof parsed.activePrimaryStorageId === "string" && parsed.activePrimaryStorageId.trim()
        ? { activePrimaryStorageId: parsed.activePrimaryStorageId.trim() }
        : {}),
      ...(typeof parsed.activePrimaryRedisId === "string" && parsed.activePrimaryRedisId.trim()
        ? { activePrimaryRedisId: parsed.activePrimaryRedisId.trim() }
        : {}),
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : defaults.nodes,
      databases: Array.isArray(parsed.databases) ? parsed.databases : defaults.databases,
      objectStorages: Array.isArray(parsed.objectStorages) ? parsed.objectStorages : defaults.objectStorages,
      ...(Array.isArray(parsed.redisProfiles) ? { redisProfiles: parsed.redisProfiles } : {}),
      redis: { ...defaults.redis, ...(parsed.redis || {}) },
      tunnel: { ...defaults.tunnel, ...(parsed.tunnel || {}) },
      sotPriority: sanitizeSotPriority(parsed.sotPriority),
      schedulerPolicy: { ...defaults.schedulerPolicy, ...(parsed.schedulerPolicy || {}) },
      ...(parsed.gitRepo && typeof parsed.gitRepo === "object"
        ? {
            gitRepo: {
              url: typeof parsed.gitRepo.url === "string" ? parsed.gitRepo.url : "https://github.com/aqshalzuhdi/career-ops.git",
              branch: typeof parsed.gitRepo.branch === "string" ? parsed.gitRepo.branch : "main",
              ...(typeof parsed.gitRepo.patEnc === "string" && parsed.gitRepo.patEnc ? { patEnc: parsed.gitRepo.patEnc } : {}),
            },
          }
        : {}),
    };
  } catch (err) {
    void recordErrorLog({
      source: "server-control-store",
      username: "system",
      error: err,
      context: { operation: "read_bootstrap_config" },
    });
    return createDefaultServerControlConfig();
  }
}

export function writeServerControlConfigAtomic(config: ServerControlConfig): void {
  const filePath = getBootstrapConfigPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(config, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function cleanId(raw: unknown, fallbackPrefix: string): string {
  const value = String(raw || "").trim();
  if (VALID_ID_RE.test(value)) return value;
  return `${fallbackPrefix}-${crypto.randomBytes(4).toString("hex")}`;
}

export function mergeServerControlConfigUpdate(
  current: ServerControlConfig,
  payload: Record<string, unknown>,
  actor: string,
): ServerControlConfig {
  const next: ServerControlConfig = {
    ...current,
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
  };

  if (Array.isArray(payload.nodes)) {
    const existingNodesById = new Map(current.nodes.map((n) => [n.id, n]));
    next.nodes = payload.nodes
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => {
        const id = cleanId(item.id, "node");
        const prev = existingNodesById.get(id);
        const plainToken = typeof item.agentToken === "string" ? item.agentToken.trim() : "";
        const clearToken = item.clearAgentToken === true;
        let agentTokenEnc = prev?.agentTokenEnc;
        let agentTokenHash = prev?.agentTokenHash;
        let agentTokenPreview = prev?.agentTokenPreview;
        if (clearToken) {
          agentTokenEnc = undefined;
          agentTokenHash = undefined;
          agentTokenPreview = undefined;
        } else if (plainToken) {
          agentTokenEnc = encryptServerSecret(plainToken);
          agentTokenHash = crypto.createHash("sha256").update(plainToken, "utf8").digest("hex");
          agentTokenPreview = plainToken.length >= 4 ? `••••${plainToken.slice(-4)}` : "••••";
        }
        const plainTunnelToken = typeof item.cfTunnelToken === "string" ? item.cfTunnelToken.trim() : "";
        const clearTunnelToken = item.clearCfTunnelToken === true;
        let cfTunnelTokenEnc = prev?.cfTunnelTokenEnc;
        let cfTunnelTokenPreview = prev?.cfTunnelTokenPreview;
        if (clearTunnelToken) {
          cfTunnelTokenEnc = undefined;
          cfTunnelTokenPreview = undefined;
        } else if (plainTunnelToken) {
          cfTunnelTokenEnc = encryptServerSecret(plainTunnelToken);
          cfTunnelTokenPreview = plainTunnelToken.length >= 4 ? `••••${plainTunnelToken.slice(-4)}` : "••••";
        }
        const tunnelTarget = String(item.tunnelTarget ?? prev?.tunnelTarget ?? "").trim().slice(0, 255);
        const authMode: NodeAuthMode =
          item.authMode === "token"
            ? "token"
            : item.authMode === "unauthenticated"
              ? "unauthenticated"
              : agentTokenHash || agentTokenEnc
                ? "token"
                : "unauthenticated";
        const nextRole: NodeRole = item.role === "failover" || item.role === "lb_member" ? item.role : "primary";
        let cronFiles: NodeCronFile[] = item.cronFiles !== undefined
          ? sanitizeCronFiles(item.cronFiles)
          : prev?.cronFiles ? sanitizeCronFiles(prev.cronFiles) : ["server-control-agent"];
        // Auto-toggle co-sync when switching node between Primary and Failover.
        if (nextRole === "primary") {
          cronFiles = cronFiles.filter((f) => f !== "co-sync");
        } else if (nextRole === "failover" && prev?.role === "primary" && !cronFiles.includes("co-sync")) {
          cronFiles = [...cronFiles, "co-sync"];
        }
        let nextSsh: NodeSshConfig | undefined = prev?.ssh;
        if (item.ssh && typeof item.ssh === "object") {
          const s = item.ssh as Record<string, unknown>;
          const plainSshSecret = typeof s.secret === "string" ? s.secret.trim() : "";
          const clearSshSecret = s.clearSecret === true;
          const sshHost = String(s.host ?? prev?.ssh?.host ?? "").trim().slice(0, 255);
          if (sshHost) {
            nextSsh = {
              host: sshHost,
              port: Math.min(65535, Math.max(1, Math.round(Number(s.port ?? prev?.ssh?.port ?? 22)))),
              user: String(s.user ?? prev?.ssh?.user ?? "root").trim().slice(0, 64),
              authType: s.authType === "password" ? "password" : "key",
              secretEnc: clearSshSecret ? undefined : plainSshSecret ? encryptServerSecret(plainSshSecret) : prev?.ssh?.secretEnc,
            };
          } else {
            nextSsh = undefined;
          }
        }
        return {
          id,
          name: String(item.name || "Node").trim().slice(0, 80),
          role: nextRole,
          host: String(item.host || "").trim().slice(0, 200),
          egressIp: String(item.egressIp || "").trim().slice(0, 64),
          region: String(item.region || "").trim().slice(0, 48),
          healthUrl: String(item.healthUrl || "").trim().slice(0, 300),
          tunnelEnabled: item.tunnelEnabled !== false,
          enabled: item.enabled !== false,
          notes: String(item.notes || "").trim().slice(0, 300),
          authMode,
          cronFiles,
          ...(typeof item.gitRepoUrl === "string" && item.gitRepoUrl.trim() ? { gitRepoUrl: item.gitRepoUrl.trim().slice(0, 300) } : {}),
          ...(typeof item.gitRepoBranch === "string" && item.gitRepoBranch.trim() ? { gitRepoBranch: item.gitRepoBranch.trim().slice(0, 80) } : {}),
          ...(nextSsh ? { ssh: nextSsh } : {}),
          ...(tunnelTarget ? { tunnelTarget } : {}),
          ...(cfTunnelTokenEnc ? { cfTunnelTokenEnc } : {}),
          ...(cfTunnelTokenPreview ? { cfTunnelTokenPreview } : {}),
          ...(agentTokenEnc ? { agentTokenEnc } : {}),
          ...(agentTokenHash ? { agentTokenHash } : {}),
          ...(agentTokenPreview ? { agentTokenPreview } : {}),
          ...(prev?.lastSeenAt ? { lastSeenAt: prev.lastSeenAt } : {}),
          ...(prev?.agentVersion ? { agentVersion: prev.agentVersion } : {}),
        };
      });
  }

  if (Array.isArray(payload.databases)) {
    const existingById = new Map(current.databases.map((db) => [db.id, db]));
    next.databases = payload.databases
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => {
        const id = cleanId(item.id, "db");
        const prev = existingById.get(id);
        const plainSecret = typeof item.secret === "string" ? item.secret : "";
        const plainCa = typeof item.caCertPem === "string" ? item.caCertPem.trim() : "";
        const clearCa = item.clearCaCert === true;
        const rawSsl = String(item.sslMode || "required");
        const sslMode: DbSslMode = rawSsl === "disabled" || rawSsl === "verify_ca" || rawSsl === "verify_identity" ? rawSsl : "required";
        return {
          id,
          name: String(item.name || "Database").trim().slice(0, 80),
          engine: item.engine === "postgresql" ? "postgresql" : "mysql",
          host: String(item.host || "").trim().slice(0, 255),
          port: Math.min(65535, Math.max(1, Number(item.port || (item.engine === "postgresql" ? 5432 : 3306)))),
          database: String(item.database || "").trim().slice(0, 128),
          username: String(item.username || "").trim().slice(0, 128),
          secretEnc: plainSecret ? encryptServerSecret(plainSecret) : prev?.secretEnc,
          sslMode,
          caCertPemEnc: clearCa ? undefined : plainCa ? encryptServerSecret(plainCa) : prev?.caCertPemEnc,
          poolSize: Math.min(50, Math.max(1, Number(item.poolSize || 5))),
          role: item.role === "replica" || item.role === "standby" ? item.role : "primary",
          replicationMode: item.replicationMode === "backup_only" || item.replicationMode === "async_replica" ? item.replicationMode : "off",
          enabled: item.enabled !== false,
        };
      });
  }

  if (Array.isArray(payload.objectStorages)) {
    const existingById = new Map(current.objectStorages.map((st) => [st.id, st]));
    next.objectStorages = payload.objectStorages
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => {
        const id = cleanId(item.id, "obj");
        const prev = existingById.get(id);
        const plainAk = typeof item.accessKey === "string" ? item.accessKey.trim() : "";
        const plainSk = typeof item.secretKey === "string" ? item.secretKey.trim() : "";
        return {
          id,
          name: String(item.name || "Object Storage").trim().slice(0, 80),
          provider: item.provider === "s3" || item.provider === "r2" || item.provider === "minio" ? item.provider : "u3",
          endpoint: String(item.endpoint || "").trim().slice(0, 300),
          region: String(item.region || "auto").trim().slice(0, 48),
          bucket: String(item.bucket || "").trim().slice(0, 128),
          prefix: String(item.prefix || "").trim().slice(0, 128),
          accessKeyEnc: plainAk ? encryptServerSecret(plainAk) : prev?.accessKeyEnc,
          secretKeyEnc: plainSk ? encryptServerSecret(plainSk) : prev?.secretKeyEnc,
          role: item.role === "backup" ? "backup" : "primary",
          enabled: item.enabled !== false,
        };
      });
  }

  if (typeof payload.activePrimaryDatabaseId === "string") {
    const candidateDb = payload.activePrimaryDatabaseId.trim();
    if (!candidateDb) {
      next.activePrimaryDatabaseId = undefined;
    } else if (next.databases.some((d) => d.id === candidateDb && (d.engine === "mysql" || d.engine === "postgresql") && d.enabled !== false)) {
      next.activePrimaryDatabaseId = candidateDb;
    }
  } else if (next.activePrimaryDatabaseId && !next.databases.some((d) => d.id === next.activePrimaryDatabaseId && (d.engine === "mysql" || d.engine === "postgresql"))) {
    next.activePrimaryDatabaseId = undefined;
  }

  if (typeof payload.activePrimaryStorageId === "string") {
    const candidateSt = payload.activePrimaryStorageId.trim();
    if (!candidateSt) {
      next.activePrimaryStorageId = undefined;
    } else if (next.objectStorages.some((s) => s.id === candidateSt && s.enabled !== false)) {
      next.activePrimaryStorageId = candidateSt;
    }
  } else if (next.activePrimaryStorageId && !next.objectStorages.some((s) => s.id === next.activePrimaryStorageId)) {
    next.activePrimaryStorageId = undefined;
  }

  if (Array.isArray(payload.redisProfiles)) {
    const prevById = new Map(getNormalizedRedisProfiles(current).map((r) => [r.id, r]));
    next.redisProfiles = payload.redisProfiles
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => {
        const id = cleanId(item.id, "redis");
        const prev = prevById.get(id);
        const plainSecret = typeof item.secret === "string" ? item.secret : "";
        return {
          id,
          name: String(item.name || "Redis Cache").trim().slice(0, 80),
          role: item.role === "replica" || item.role === "standby" ? item.role : "primary",
          enabled: item.enabled !== false,
          host: String(item.host ?? prev?.host ?? "").trim().slice(0, 255),
          port: Math.min(65535, Math.max(1, Number(item.port ?? prev?.port ?? 6379))),
          username: String(item.username ?? prev?.username ?? "").trim().slice(0, 128),
          secretEnc: plainSecret ? encryptServerSecret(plainSecret) : prev?.secretEnc,
          tls: item.tls === true,
          keyPrefix: String(item.keyPrefix ?? prev?.keyPrefix ?? "co:").trim().slice(0, 32) || "co:",
          defaultTtlSeconds: Math.min(86400, Math.max(5, Number(item.defaultTtlSeconds ?? prev?.defaultTtlSeconds ?? 60))),
          failOpen: item.failOpen !== false,
        };
      });
  }

  if (typeof payload.activePrimaryRedisId === "string") {
    const candidateRedis = payload.activePrimaryRedisId.trim();
    const list = getNormalizedRedisProfiles(next);
    if (!candidateRedis) {
      next.activePrimaryRedisId = undefined;
    } else if (list.some((r) => r.id === candidateRedis && r.enabled !== false)) {
      next.activePrimaryRedisId = candidateRedis;
    }
  } else if (next.activePrimaryRedisId && !getNormalizedRedisProfiles(next).some((r) => r.id === next.activePrimaryRedisId)) {
    next.activePrimaryRedisId = undefined;
  }

  if (payload.redis && typeof payload.redis === "object") {
    const r = payload.redis as Record<string, unknown>;
    const plainSecret = typeof r.secret === "string" ? r.secret : "";
    next.redis = {
      enabled: r.enabled === true,
      host: String(r.host ?? current.redis.host).trim().slice(0, 255),
      port: Math.min(65535, Math.max(1, Number(r.port ?? current.redis.port))),
      username: String(r.username ?? current.redis.username).trim().slice(0, 128),
      secretEnc: plainSecret ? encryptServerSecret(plainSecret) : current.redis.secretEnc,
      tls: r.tls === true,
      keyPrefix: String(r.keyPrefix ?? current.redis.keyPrefix).trim().slice(0, 32) || "co:",
      defaultTtlSeconds: Math.min(86400, Math.max(5, Number(r.defaultTtlSeconds ?? current.redis.defaultTtlSeconds))),
      failOpen: r.failOpen !== false,
    };
  } else if (Array.isArray(payload.redisProfiles) || typeof payload.activePrimaryRedisId === "string") {
    const active = getActiveRedisProfile(next);
    next.redis = {
      enabled: active.enabled,
      host: active.host,
      port: active.port,
      username: active.username,
      secretEnc: active.secretEnc,
      tls: active.tls,
      keyPrefix: active.keyPrefix,
      defaultTtlSeconds: active.defaultTtlSeconds,
      failOpen: active.failOpen,
    };
  }

  if (payload.tunnel && typeof payload.tunnel === "object") {
    const t = payload.tunnel as Record<string, unknown>;
    const plainApi = typeof t.cfApiToken === "string" ? t.cfApiToken.trim() : "";
    const plainTunnel = typeof t.cfTunnelToken === "string" ? t.cfTunnelToken.trim() : "";
    next.tunnel = {
      enabled: t.enabled !== false,
      activeNodeId: String(t.activeNodeId ?? current.tunnel.activeNodeId).trim().slice(0, 64),
      failoverMode: t.failoverMode === "load_balancer" ? "load_balancer" : "active_passive",
      healthCheckIntervalSec: Math.min(3600, Math.max(15, Number(t.healthCheckIntervalSec ?? current.tunnel.healthCheckIntervalSec))),
      autoFailover: t.autoFailover === true,
      cfZoneId: String(t.cfZoneId ?? current.tunnel.cfZoneId).trim().slice(0, 64),
      cfRecordName: String(t.cfRecordName ?? current.tunnel.cfRecordName).trim().slice(0, 255),
      cfApiTokenEnc: plainApi ? encryptServerSecret(plainApi) : current.tunnel.cfApiTokenEnc,
      cfTunnelTokenEnc: plainTunnel ? encryptServerSecret(plainTunnel) : current.tunnel.cfTunnelTokenEnc,
    };
  }

  if (payload.sotPriority !== undefined) {
    next.sotPriority = sanitizeSotPriority(payload.sotPriority);
  }

  if (payload.schedulerPolicy && typeof payload.schedulerPolicy === "object") {
    const s = payload.schedulerPolicy as Record<string, unknown>;
    next.schedulerPolicy = {
      globalPaused: s.globalPaused === true,
      disabledJobIds: Array.isArray(s.disabledJobIds)
        ? Array.from(new Set(s.disabledJobIds.map((id) => String(id || "").trim()).filter(Boolean)))
        : current.schedulerPolicy.disabledJobIds,
      backupIntervalMinutes: Math.min(10080, Math.max(15, Number(s.backupIntervalMinutes ?? current.schedulerPolicy.backupIntervalMinutes))),
      replicationIntervalSec: Math.min(3600, Math.max(10, Number(s.replicationIntervalSec ?? current.schedulerPolicy.replicationIntervalSec))),
    };
  }

  if (payload.gitRepo && typeof payload.gitRepo === "object") {
    const g = payload.gitRepo as Record<string, unknown>;
    const plainPat = typeof g.pat === "string" ? g.pat.trim() : "";
    const clearPat = g.clearPat === true;
    const url = String(g.url ?? current.gitRepo?.url ?? "https://github.com/aqshalzuhdi/career-ops.git").trim().slice(0, 300);
    const branch = String(g.branch ?? current.gitRepo?.branch ?? "main").trim().slice(0, 80) || "main";
    next.gitRepo = {
      url,
      branch,
      patEnc: clearPat ? undefined : plainPat ? encryptServerSecret(plainPat) : current.gitRepo?.patEnc,
    };
  }

  return next;
}

const globalForTelemetry = globalThis as typeof globalThis & {
  __coTelemetryHistory?: TelemetryHistoryPoint[];
  __coPrevCpuTimes?: { idle: number; total: number };
};

function readCpuUsagePct(): number {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  const prev = globalForTelemetry.__coPrevCpuTimes;
  globalForTelemetry.__coPrevCpuTimes = { idle, total };
  if (!prev) {
    const load = os.loadavg()[0] || 0;
    return Math.min(100, Math.max(0, Math.round((load / Math.max(1, cpus.length)) * 100)));
  }
  const diffTotal = total - prev.total;
  const diffIdle = idle - prev.idle;
  if (diffTotal <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round(((diffTotal - diffIdle) / diffTotal) * 100)));
}

function readSwapInfo(): { swapTotalBytes: number; swapUsedBytes: number; swapUsedPct: number } {
  try {
    if (!fs.existsSync("/proc/meminfo")) {
      return { swapTotalBytes: 0, swapUsedBytes: 0, swapUsedPct: 0 };
    }
    const text = fs.readFileSync("/proc/meminfo", "utf8");
    const totalMatch = text.match(/^SwapTotal:\s+(\d+)\s+kB$/m);
    const freeMatch = text.match(/^SwapFree:\s+(\d+)\s+kB$/m);
    const swapTotalBytes = totalMatch ? Number(totalMatch[1]) * 1024 : 0;
    const swapFreeBytes = freeMatch ? Number(freeMatch[1]) * 1024 : 0;
    const swapUsedBytes = Math.max(0, swapTotalBytes - swapFreeBytes);
    const swapUsedPct = swapTotalBytes > 0 ? Math.round((swapUsedBytes / swapTotalBytes) * 100) : 0;
    return { swapTotalBytes, swapUsedBytes, swapUsedPct };
  } catch {
    return { swapTotalBytes: 0, swapUsedBytes: 0, swapUsedPct: 0 };
  }
}

function readDiskInfo(): { diskTotalBytes: number; diskUsedBytes: number; diskFreeBytes: number; diskUsedPct: number } {
  try {
    const stat = fs.statfsSync("/");
    const diskTotalBytes = Number(stat.blocks) * Number(stat.bsize);
    const diskFreeBytes = Number(stat.bavail) * Number(stat.bsize);
    const diskUsedBytes = Math.max(0, diskTotalBytes - diskFreeBytes);
    const diskUsedPct = diskTotalBytes > 0 ? Math.round((diskUsedBytes / diskTotalBytes) * 100) : 0;
    return { diskTotalBytes, diskUsedBytes, diskFreeBytes, diskUsedPct };
  } catch {
    return { diskTotalBytes: 0, diskUsedBytes: 0, diskFreeBytes: 0, diskUsedPct: 0 };
  }
}

function scanProcCmdlines(): string[] {
  const cmdlines: string[] = [];
  try {
    if (!fs.existsSync("/proc")) return cmdlines;
    for (const entry of fs.readdirSync("/proc")) {
      if (!/^\d+$/.test(entry)) continue;
      try {
        const raw = fs.readFileSync(`/proc/${entry}/cmdline`, "utf8");
        if (raw) cmdlines.push(raw.replace(/\u0000/g, " ").trim());
      } catch {
      }
    }
  } catch {
  }
  return cmdlines;
}

function getNetworkInterfaces(): NetworkInterfaceItem[] {
  const out: NetworkInterfaceItem[] = [];
  const map = os.networkInterfaces();
  for (const [name, list] of Object.entries(map)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (item.internal) continue;
      out.push({ name, family: String(item.family), address: item.address });
    }
  }
  return out.slice(0, 12);
}

function readLastSyncAt(): string | null {
  try {
    if (!fs.existsSync("/tmp/co-sync.log")) return null;
    const text = fs.readFileSync("/tmp/co-sync.log", "utf8").trim();
    if (!text) return null;
    const lines = text.split(/\r?\n/);
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 20); i--) {
      const m = lines[i].match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/);
      if (m) return m[0];
    }
    return null;
  } catch {
    return null;
  }
}

function readNodeIdFromAgentEnv(): string {
  const direct = process.env.CAREER_OPS_NODE_ID?.trim();
  if (direct) return direct;
  try {
    const candidates = [
      path.join(getDataRoot(), ".env.agent"),
      "/opt/career-ops/.env.agent",
    ];
    for (const filePath of candidates) {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, "utf8");
      const m = raw.match(/^\s*(?:export\s+)?CAREER_OPS_NODE_ID\s*=\s*["']?([^"'\r\n#]+)["']?/m);
      if (m && m[1]?.trim()) return m[1].trim();
    }
  } catch {
  }
  return "";
}

function matchesNodeHostname(node: ServerNodeProfile, hostname: string): boolean {
  const envNodeId = readNodeIdFromAgentEnv().toLowerCase();
  if (envNodeId) return node.id.toLowerCase() === envNodeId;
  const hostLc = hostname.trim().toLowerCase();
  if (!hostLc) return false;
  const nodeHost = node.host.trim().toLowerCase();
  if (nodeHost && (hostLc === nodeHost || hostLc.includes(nodeHost) || nodeHost.includes(hostLc))) return true;
  return false;
}

async function probeNodeHealth(node: ServerNodeProfile, hostname: string, checkedAt: string): Promise<NodeProbeItem> {
  const isCurrentHost = matchesNodeHostname(node, hostname);
  const rawUrl = String(node.healthUrl || "").trim();
  if (!rawUrl || (!rawUrl.startsWith("http://") && !rawUrl.startsWith("https://"))) {
    return {
      id: node.id,
      name: node.name,
      role: node.role,
      host: node.host,
      egressIp: node.egressIp,
      region: node.region,
      ok: isCurrentHost,
      latencyMs: null,
      httpStatus: null,
      isCurrentHost,
      detail: isCurrentHost ? "Serving current request (no healthUrl set)" : "No healthUrl configured",
      checkedAt,
    };
  }
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(rawUrl, { method: "GET", signal: controller.signal, cache: "no-store", redirect: "manual" });
    const latencyMs = Date.now() - started;
    const ok = res.status >= 200 && res.status < 400;
    return {
      id: node.id,
      name: node.name,
      role: node.role,
      host: node.host,
      egressIp: node.egressIp,
      region: node.region,
      ok,
      latencyMs,
      httpStatus: res.status,
      isCurrentHost,
      detail: `HTTP ${res.status}`,
      checkedAt,
    };
  } catch (err) {
    return {
      id: node.id,
      name: node.name,
      role: node.role,
      host: node.host,
      egressIp: node.egressIp,
      region: node.region,
      ok: false,
      latencyMs: Date.now() - started,
      httpStatus: null,
      isCurrentHost,
      detail: err instanceof Error ? err.message : String(err),
      checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function collectLocalServerTelemetry(config?: ServerControlConfig): Promise<LocalTelemetrySnapshot> {
  const cpus = os.cpus();
  const totalMemBytes = os.totalmem();
  const freeMemBytes = os.freemem();
  const usedMemBytes = Math.max(0, totalMemBytes - freeMemBytes);
  const usedMemPct = totalMemBytes > 0 ? Math.round((usedMemBytes / totalMemBytes) * 100) : 0;
  const cpuUsagePct = readCpuUsagePct();
  const swap = readSwapInfo();
  const disk = readDiskInfo();
  const loads = os.loadavg();
  const mem = process.memoryUsage();
  let appVersion = "unknown";
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as { version?: string };
    if (pkg.version) appVersion = pkg.version;
  } catch {
  }

  const mysqlEnabled = isMysqlEnabled();
  const u3Enabled = isU3Enabled();
  let mysqlReachable = false;
  let mysqlLatencyMs: number | null = null;
  let mysqlTableCount: number | null = null;
  let mysqlVersion: string | null = null;
  let mysqlSizeBytes: number | null = null;
  let mysqlConnections: number | null = null;

  if (mysqlEnabled) {
    const started = Date.now();
    try {
      const pool = getMysqlPool();
      const [verRows] = await pool.query<RowDataPacket[]>("SELECT VERSION() AS ver");
      mysqlLatencyMs = Date.now() - started;
      mysqlReachable = true;
      mysqlVersion = String(verRows[0]?.ver || "");
      const [tblRows] = await pool.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS cnt, COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS bytes FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()",
      );
      mysqlTableCount = Number(tblRows[0]?.cnt || 0);
      mysqlSizeBytes = Number(tblRows[0]?.bytes || 0);
      try {
        const [connRows] = await pool.query<RowDataPacket[]>("SHOW STATUS LIKE 'Threads_connected'");
        mysqlConnections = connRows[0]?.Value !== undefined ? Number(connRows[0].Value) : null;
      } catch {
      }
    } catch {
      mysqlLatencyMs = Date.now() - started;
      mysqlReachable = false;
    }
  }

  const cmdlines = scanProcCmdlines();
  const countMatches = (re: RegExp) => cmdlines.filter((c) => re.test(c)).length;
  const uiCount = countMatches(/ui-server\.mjs/);
  const nextCount = countMatches(/next-server/);
  const cfCount = countMatches(/(?:^|\/|\s)cloudflared(?:\s|$)/);
  const cronCount = countMatches(/(?:^|\/|\s)cron(?:d)?(?:\s|$)/);
  const schedulerLoopCount = countMatches(/scheduled-jobs-runner\.mjs/);
  const coRunCount = countMatches(/co-run\.sh/);
  let schedulerTickFresh = false;
  try {
    const tickPath = path.join(getDataRoot(), "data", "scheduled-jobs.json.tick");
    if (fs.existsSync(tickPath)) {
      const mtimeMs = fs.statSync(tickPath).mtimeMs;
      schedulerTickFresh = Number.isFinite(mtimeMs) && Date.now() - mtimeMs <= 5 * 60_000;
    }
  } catch {
    schedulerTickFresh = false;
  }
  const hasCoRunLoop = schedulerLoopCount > 0 || (coRunCount > 0 && schedulerTickFresh);
  const cronRunning = cronCount > 0 || hasCoRunLoop;
  const cronEffectiveCount = cronCount > 0 ? cronCount : (hasCoRunLoop ? Math.max(1, schedulerLoopCount) : 0);
  const cronDetail =
    cronCount > 0 && hasCoRunLoop
      ? "OS cron daemon + co-run loop"
      : cronCount > 0
        ? "OS cron daemon"
        : hasCoRunLoop
          ? "co-run scheduler loop"
          : "Scheduled tasks runner (stopped)";

  const services: ServiceStatusItem[] = [
    { name: "ui-server", label: "Web UI Server", running: uiCount > 0, count: uiCount, detail: "node ui-server.mjs" },
    { name: "next-server", label: "Next.js Runtime", running: nextCount > 0, count: nextCount, detail: `Node ${process.version}` },
    { name: "cloudflared", label: "Cloudflare Tunnel", running: cfCount > 0, count: cfCount, detail: cfCount > 1 ? "Duplicate process detected" : "QUIC tunnel daemon" },
    { name: "cron", label: "Cron Daemon", running: cronRunning, count: cronEffectiveCount, detail: cronDetail },
    { name: "mysql", label: "MySQL SOT", running: mysqlReachable, count: mysqlReachable ? 1 : 0, detail: mysqlVersion || (mysqlEnabled ? "Unreachable" : "Disabled") },
    { name: "u3", label: "U3 Object Storage", running: u3Enabled, count: u3Enabled ? 1 : 0, detail: u3Enabled ? "Configured" : "Disabled" },
  ];

  const checkedAt = new Date().toISOString();
  const history = globalForTelemetry.__coTelemetryHistory || [];
  const labelTime = checkedAt.slice(11, 19);
  history.push({
    ts: labelTime,
    cpuPct: cpuUsagePct,
    memPct: usedMemPct,
    diskPct: disk.diskUsedPct,
    mysqlRttMs: mysqlLatencyMs ?? 0,
    rssMb: Math.round(mem.rss / (1024 * 1024)),
  });
  if (history.length > 30) history.splice(0, history.length - 30);
  globalForTelemetry.__coTelemetryHistory = history;

  const hostname = os.hostname();
  const failoverActive = fs.existsSync("/tmp/co-failover.active");
  const lastSyncAt = readLastSyncAt();
  const nodeProbes: NodeProbeItem[] = [];
  const profileProbes: ProfileProbeItem[] = [];
  let activeNodeLabel: string | null = null;

  if (config) {
    const enabledNodes = config.nodes.filter((n) => n.enabled);
    const nResults = await Promise.all(enabledNodes.map((n) => probeNodeHealth(n, hostname, checkedAt)));
    nodeProbes.push(...nResults);
    const matchedNode = nResults.find((n) => n.isCurrentHost);
    if (matchedNode) {
      activeNodeLabel = `${matchedNode.name} (${matchedNode.role})`;
    }

    const dbTasks = config.databases
      .slice(0, 8)
      .map(async (db): Promise<ProfileProbeItem> => {
        const target = `${db.engine}://${db.host || "-"}:${db.port}${db.database ? `/${db.database}` : ""}`;
        if (!db.enabled) {
          return {
            id: db.id,
            name: db.name,
            kind: "database",
            target,
            ok: false,
            latencyMs: 0,
            detail: "Disabled / deactivated in config",
            checkedAt,
            metrics: {
              status: "disabled",
              role: db.role,
              storageBytes: null,
              tableCount: null,
              connections: null,
              bytesSent: null,
              bytesReceived: null,
              uptimeSec: null,
              questions: null,
              slowQueries: null,
              replicationLagSec: null,
            },
          };
        }
        if (!db.host) {
          return {
            id: db.id,
            name: db.name,
            kind: "database",
            target,
            ok: false,
            latencyMs: 0,
            detail: "Host not configured",
            checkedAt,
            metrics: {
              status: "deactive",
              role: db.role,
              storageBytes: null,
              tableCount: null,
              connections: null,
              bytesSent: null,
              bytesReceived: null,
              uptimeSec: null,
              questions: null,
              slowQueries: null,
              replicationLagSec: null,
            },
          };
        }
        const res = await testDatabaseProfileConnection(db, 3500);
        let metrics: DatabaseLiveMetrics = {
          status: res.ok ? (res.latencyMs > 2500 ? "stale" : "active") : "offline",
          role: db.role,
          storageBytes: null,
          tableCount: null,
          connections: null,
          bytesSent: null,
          bytesReceived: null,
          uptimeSec: null,
          questions: null,
          slowQueries: null,
          replicationLagSec: null,
        };
        if (res.ok && db.engine === "mysql") {
          let conn: mysql.Connection | undefined;
          try {
            const password = decryptServerSecret(db.secretEnc);
            const sslOpts = buildMysqlSslOptions(db.sslMode, db.caCertPemEnc);
            conn = await mysql.createConnection({
              host: db.host,
              port: db.port,
              user: db.username,
              password,
              database: db.database || undefined,
              connectTimeout: 3500,
              ...(sslOpts ? { ssl: sslOpts } : {}),
            });
            if (db.database) {
              const [sizeRows] = await conn.query<RowDataPacket[]>(
                "SELECT COUNT(*) AS cnt, COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS bytes FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()",
              );
              if (sizeRows[0]) {
                metrics.tableCount = Number(sizeRows[0].cnt || 0);
                metrics.storageBytes = Number(sizeRows[0].bytes || 0);
              }
            }
            const [statusRows] = await conn.query<RowDataPacket[]>(
              "SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected','Bytes_sent','Bytes_received','Uptime','Questions','Slow_queries')",
            );
            for (const row of statusRows) {
              const key = String(row.Variable_name || "");
              const num = Number(row.Value);
              if (!Number.isFinite(num)) continue;
              if (key === "Threads_connected") metrics.connections = num;
              else if (key === "Bytes_sent") metrics.bytesSent = num;
              else if (key === "Bytes_received") metrics.bytesReceived = num;
              else if (key === "Uptime") metrics.uptimeSec = num;
              else if (key === "Questions") metrics.questions = num;
              else if (key === "Slow_queries") metrics.slowQueries = num;
            }
            if (db.role === "replica") {
              try {
                const [repRows] = await conn.query<RowDataPacket[]>("SHOW REPLICA STATUS");
                const r = repRows[0];
                if (r && r.Seconds_Behind_Source != null) {
                  metrics.replicationLagSec = Number(r.Seconds_Behind_Source);
                }
              } catch {
                try {
                  const [slaveRows] = await conn.query<RowDataPacket[]>("SHOW SLAVE STATUS");
                  const r = slaveRows[0];
                  if (r && r.Seconds_Behind_Master != null) {
                    metrics.replicationLagSec = Number(r.Seconds_Behind_Master);
                  }
                } catch {
                }
              }
            }
            if (metrics.replicationLagSec != null && metrics.replicationLagSec > 300) {
              metrics.status = "stale";
            }
          } catch {
          } finally {
            if (conn) await conn.end().catch(() => {});
          }
        }
        return {
          id: db.id,
          name: db.name,
          kind: "database",
          target,
          ok: res.ok,
          latencyMs: res.latencyMs,
          detail: res.detail,
          checkedAt,
          metrics,
        };
      });

    const objTasks = config.objectStorages
      .filter((st) => st.enabled && st.endpoint && st.bucket)
      .slice(0, 4)
      .map(async (st): Promise<ProfileProbeItem> => {
        const res = await testObjectStorageProfileConnection(st);
        return {
          id: st.id,
          name: st.name,
          kind: "object_storage",
          target: `${st.provider.toUpperCase()} ${st.bucket}`,
          ok: res.ok,
          latencyMs: res.latencyMs,
          detail: res.detail,
          checkedAt,
        };
      });

    const redisTasks =
      config.redis.enabled && config.redis.host
        ? [
            testRedisProfileConnection(config.redis, 2500).then((res): ProfileProbeItem => ({
              id: "redis",
              name: "Redis Cache",
              kind: "redis",
              target: `${config.redis.host}:${config.redis.port}`,
              ok: res.ok,
              latencyMs: res.latencyMs,
              detail: res.detail,
              checkedAt,
            })),
          ]
        : [];

    const pSettled = await Promise.allSettled([...dbTasks, ...objTasks, ...redisTasks]);
    for (const item of pSettled) {
      if (item.status === "fulfilled") profileProbes.push(item.value);
    }
  }

  return {
    hostname,
    platform: `${os.platform()}/${os.arch()}`,
    osType: os.type(),
    osRelease: os.release(),
    arch: os.arch(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    uptimeSec: Math.round(os.uptime()),
    cpuCount: cpus.length,
    cpuModel: cpus[0]?.model?.trim() || "Unknown CPU",
    cpuUsagePct,
    totalMemBytes,
    usedMemBytes,
    freeMemBytes,
    usedMemPct,
    swapTotalBytes: swap.swapTotalBytes,
    swapUsedBytes: swap.swapUsedBytes,
    swapUsedPct: swap.swapUsedPct,
    diskTotalBytes: disk.diskTotalBytes,
    diskUsedBytes: disk.diskUsedBytes,
    diskFreeBytes: disk.diskFreeBytes,
    diskUsedPct: disk.diskUsedPct,
    loadAvg1m: Number((loads[0] || 0).toFixed(2)),
    loadAvg5m: Number((loads[1] || 0).toFixed(2)),
    loadAvg15m: Number((loads[2] || 0).toFixed(2)),
    nodeVersion: process.version,
    pid: process.pid,
    rssBytes: mem.rss,
    heapUsedBytes: mem.heapUsed,
    heapTotalBytes: mem.heapTotal,
    externalBytes: mem.external,
    appVersion,
    buildLockPresent: fs.existsSync("/tmp/co-sync.building"),
    mysqlEnabled,
    u3Enabled,
    mysqlReachable,
    mysqlLatencyMs,
    mysqlTableCount,
    mysqlVersion,
    mysqlSizeBytes,
    mysqlConnections,
    activeNodeLabel,
    failoverActive,
    lastSyncAt,
    nodeProbes,
    profileProbes,
    services,
    networkInterfaces: getNetworkInterfaces(),
    history: [...history],
    checkedAt,
  };
}

function tcpProbe(host: string, port: number, timeoutMs = 5000): Promise<{ ok: boolean; latencyMs: number; detail: string }> {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = net.createConnection({ host, port, timeout: timeoutMs });
    let done = false;
    const finish = (ok: boolean, detail: string) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve({ ok, latencyMs: Date.now() - started, detail });
    };
    socket.on("connect", () => finish(true, `TCP reachable on ${host}:${port}`));
    socket.on("timeout", () => finish(false, `TCP timeout after ${timeoutMs}ms on ${host}:${port}`));
    socket.on("error", (err) => finish(false, err.message));
  });
}

export function buildMysqlSslOptions(
  sslMode: DbSslMode,
  caCertPemEnc?: string,
): Record<string, unknown> | undefined {
  if (sslMode === "disabled") return undefined;
  if (sslMode === "required") return { rejectUnauthorized: false };
  const caPem = caCertPemEnc ? decryptServerSecret(caCertPemEnc).trim() : "";
  if (sslMode === "verify_ca") {
    return {
      rejectUnauthorized: true,
      ...(caPem ? { ca: caPem } : {}),
      checkServerIdentity: () => undefined,
    };
  }
  return {
    rejectUnauthorized: true,
    ...(caPem ? { ca: caPem } : {}),
  };
}

export interface NodeLiveSnapshot {
  nodeId: string;
  hostname: string;
  osType: string;
  osRelease: string;
  arch: string;
  uptimeSec: number;
  cpuCount: number;
  cpuUsagePct: number;
  usedMemBytes: number;
  totalMemBytes: number;
  usedMemPct: number;
  swapUsedPct: number;
  diskUsedBytes: number;
  diskTotalBytes: number;
  diskUsedPct: number;
  loadAvg1m: number;
  loadAvg5m: number;
  loadAvg15m: number;
  rssBytes: number;
  appVersion: string;
  nodeVersion: string;
  buildLockPresent: boolean;
  failoverActive: boolean;
  lastSyncAt: string | null;
  mysqlReachable: boolean;
  mysqlLatencyMs: number | null;
  services: ServiceStatusItem[];
  networkInterfaces: NetworkInterfaceItem[];
  checkedAt: string;
}

export interface FleetNodeStatus {
  node: ServerNodeProfile;
  isCurrentHost: boolean;
  freshness: "live" | "stale" | "offline";
  probeOk: boolean;
  probeLatencyMs: number | null;
  probeHttpStatus: number | null;
  probeDetail: string;
  snapshot: NodeLiveSnapshot | null;
}

function getNodeSnapshotsPath(): string {
  return path.join(getDataRoot(), ".career-ops-web", "node-telemetry.json");
}

function readLocalNodeSnapshots(): Record<string, NodeLiveSnapshot> {
  const filePath = getNodeSnapshotsPath();
  if (!fs.existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, NodeLiveSnapshot>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function resolveCurrentNodeId(config: ServerControlConfig, hostname: string): string {
  const envNodeId = readNodeIdFromAgentEnv();
  if (envNodeId) return envNodeId;
  const matched = config.nodes.find((n) => matchesNodeHostname(n, hostname));
  return matched?.id || config.nodes[0]?.id || "vps-1";
}

export async function saveLocalNodeSnapshot(
  config: ServerControlConfig,
  telemetry: LocalTelemetrySnapshot,
): Promise<NodeLiveSnapshot> {
  const nodeId = resolveCurrentNodeId(config, telemetry.hostname);
  const snapshot: NodeLiveSnapshot = {
    nodeId,
    hostname: telemetry.hostname,
    osType: telemetry.osType,
    osRelease: telemetry.osRelease,
    arch: telemetry.arch,
    uptimeSec: telemetry.uptimeSec,
    cpuCount: telemetry.cpuCount,
    cpuUsagePct: telemetry.cpuUsagePct,
    usedMemBytes: telemetry.usedMemBytes,
    totalMemBytes: telemetry.totalMemBytes,
    usedMemPct: telemetry.usedMemPct,
    swapUsedPct: telemetry.swapUsedPct,
    diskUsedBytes: telemetry.diskUsedBytes,
    diskTotalBytes: telemetry.diskTotalBytes,
    diskUsedPct: telemetry.diskUsedPct,
    loadAvg1m: telemetry.loadAvg1m,
    loadAvg5m: telemetry.loadAvg5m,
    loadAvg15m: telemetry.loadAvg15m,
    rssBytes: telemetry.rssBytes,
    appVersion: telemetry.appVersion,
    nodeVersion: telemetry.nodeVersion,
    buildLockPresent: telemetry.buildLockPresent,
    failoverActive: telemetry.failoverActive,
    lastSyncAt: telemetry.lastSyncAt,
    mysqlReachable: telemetry.mysqlReachable,
    mysqlLatencyMs: telemetry.mysqlLatencyMs,
    services: telemetry.services,
    networkInterfaces: telemetry.networkInterfaces,
    checkedAt: telemetry.checkedAt,
  };
  try {
    const filePath = getNodeSnapshotsPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    const all = readLocalNodeSnapshots();
    all[nodeId] = snapshot;
    const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, `${JSON.stringify(all, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, filePath);
  } catch (err) {
    void recordErrorLog({
      source: "server-control-store",
      username: "system",
      error: err,
      context: { operation: "save_local_node_snapshot", nodeId },
    });
  }
  if (isU3Enabled()) {
    void uploadNodeTelemetryToU3(nodeId, JSON.stringify(snapshot));
  }
  return snapshot;
}

export async function loadClusterFleetSnapshots(config: ServerControlConfig): Promise<FleetNodeStatus[]> {
  const telemetry = await collectLocalServerTelemetry(config);
  const currentSnapshot = await saveLocalNodeSnapshot(config, telemetry);
  const localMap = readLocalNodeSnapshots();
  const nowMs = Date.now();
  const currentId = currentSnapshot.nodeId;
  const hostLc = telemetry.hostname.toLowerCase();

  const out: FleetNodeStatus[] = await Promise.all(
    config.nodes.map(async (node) => {
      const isCurrentHost = node.id === currentId || matchesNodeHostname(node, hostLc);

      const probe = await probeNodeHealth(node, telemetry.hostname, telemetry.checkedAt);
      let snapshot: NodeLiveSnapshot | null = isCurrentHost ? currentSnapshot : localMap[node.id] || null;
      if (!isCurrentHost && isU3Enabled()) {
        const raw = await downloadNodeTelemetryFromU3(node.id);
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as NodeLiveSnapshot;
            if (parsed && parsed.checkedAt) {
              if (!snapshot || Date.parse(parsed.checkedAt) >= Date.parse(snapshot.checkedAt)) {
                snapshot = parsed;
              }
            }
          } catch {
          }
        }
      }

      let freshness: "live" | "stale" | "offline" = "offline";
      if (isCurrentHost) {
        freshness = "live";
      } else if (snapshot && snapshot.checkedAt) {
        const ageMs = nowMs - Date.parse(snapshot.checkedAt);
        if (Number.isFinite(ageMs) && ageMs <= 180_000) freshness = "live";
        else if (Number.isFinite(ageMs)) freshness = "stale";
      } else if (probe.ok) {
        freshness = "stale";
      }

      return {
        node,
        isCurrentHost,
        freshness,
        probeOk: probe.ok,
        probeLatencyMs: probe.latencyMs,
        probeHttpStatus: probe.httpStatus,
        probeDetail: probe.detail,
        snapshot,
      };
    }),
  );

  return out;
}

export async function testDatabaseProfileConnection(profile: DatabaseProfile, timeoutMs = 8000): Promise<ConnectionTestResult> {
  if (!profile.host) {
    return { ok: false, engine: profile.engine, latencyMs: 0, detail: "Host is required." };
  }
  if (profile.engine === "postgresql") {
    const tcp = await tcpProbe(profile.host, profile.port, timeoutMs);
    return {
      ok: tcp.ok,
      engine: "postgresql",
      latencyMs: tcp.latencyMs,
      detail: tcp.ok ? `${tcp.detail} (dialect adapter mode)` : tcp.detail,
    };
  }
  const started = Date.now();
  const warnings: string[] = [];
  let conn: mysql.Connection | null = null;
  try {
    const password = decryptServerSecret(profile.secretEnc);
    conn = await mysql.createConnection({
      host: profile.host,
      port: profile.port,
      user: profile.username,
      password,
      database: profile.database || undefined,
      connectTimeout: timeoutMs,
      ssl: buildMysqlSslOptions(profile.sslMode, profile.caCertPemEnc),
    });
    await conn.query("SELECT 1 AS ok");
    try {
      await conn.query("SHOW DATABASES");
    } catch {
      warnings.push("SHOW DATABASES privilege is restricted (use HeidiSQL or explicit DB name in DBeaver).");
    }
    return {
      ok: true,
      engine: "mysql",
      latencyMs: Date.now() - started,
      detail: `Connected to MySQL ${profile.host}:${profile.port}`,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      engine: "mysql",
      latencyMs: Date.now() - started,
      detail: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

export async function testObjectStorageProfileConnection(profile: ObjectStorageProfile): Promise<ConnectionTestResult> {
  const started = Date.now();
  try {
    if (!profile.endpoint || !profile.bucket) {
      return { ok: false, engine: "s3", latencyMs: 0, detail: "Endpoint and bucket are required." };
    }
    const accessKeyId = decryptServerSecret(profile.accessKeyEnc);
    const secretAccessKey = decryptServerSecret(profile.secretKeyEnc);
    if (!accessKeyId || !secretAccessKey) {
      return { ok: false, engine: "s3", latencyMs: 0, detail: "Access key and secret key are required." };
    }
    const client = new S3Client({
      endpoint: profile.endpoint,
      region: profile.region || "auto",
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
    await client.send(new ListObjectsV2Command({ Bucket: profile.bucket, MaxKeys: 1 }));
    return {
      ok: true,
      engine: "s3",
      latencyMs: Date.now() - started,
      detail: `Connected to ${profile.provider.toUpperCase()} bucket ${profile.bucket}`,
    };
  } catch (err) {
    return {
      ok: false,
      engine: "s3",
      latencyMs: Date.now() - started,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function testRedisProfileConnection(redis: RedisCacheConfig, timeoutMs = 5000): Promise<ConnectionTestResult> {
  if (!redis.host) {
    return { ok: false, engine: "redis", latencyMs: 0, detail: "Redis host is required." };
  }
  const tcp = await tcpProbe(redis.host, redis.port, timeoutMs);
  return { ok: tcp.ok, engine: "redis", latencyMs: tcp.latencyMs, detail: tcp.detail };
}


export function getNormalizedRedisProfiles(config: ServerControlConfig): RedisProfile[] {
  if (Array.isArray(config.redisProfiles) && config.redisProfiles.length > 0) {
    return config.redisProfiles;
  }
  if (config.redis && (config.redis.host || config.redis.enabled)) {
    return [
      {
        id: "redis-primary",
        name: "Primary Redis",
        role: "primary",
        ...config.redis,
      },
    ];
  }
  return [];
}

export function getActiveRedisProfile(config: ServerControlConfig): RedisCacheConfig {
  const list = getNormalizedRedisProfiles(config);
  if (config.activePrimaryRedisId) {
    const match = list.find((r) => r.id === config.activePrimaryRedisId && r.enabled !== false);
    if (match) return match;
  }
  const primary = list.find((r) => r.role === "primary" && r.enabled !== false) || list.find((r) => r.enabled !== false);
  return primary || config.redis;
}
