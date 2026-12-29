import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { recordErrorLog } from "@/lib/error-logger";
import { getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { isU3Enabled } from "@/lib/u3-storage";

export type NodeRole = "primary" | "failover" | "lb_member";
export type DbEngine = "mysql" | "postgresql";
export type DbSslMode = "disabled" | "required" | "verify_ca";
export type DbRole = "primary" | "replica" | "standby";
export type ReplicationMode = "off" | "backup_only" | "async_replica";
export type ObjectStorageProvider = "u3" | "s3" | "r2" | "minio";
export type SotTier = "mysql" | "postgresql" | "u3" | "local";
export type FailoverMode = "active_passive" | "load_balancer";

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

export interface ServerControlConfig {
  version: 1;
  updatedAt: string;
  updatedBy: string;
  nodes: ServerNodeProfile[];
  databases: DatabaseProfile[];
  objectStorages: ObjectStorageProfile[];
  redis: RedisCacheConfig;
  tunnel: TunnelFailoverConfig;
  sotPriority: SotPriorityEntry[];
  schedulerPolicy: SchedulerPolicyConfig;
}

export interface PublicDatabaseProfile extends Omit<DatabaseProfile, "secretEnc"> {
  hasSecret: boolean;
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
  nodes: ServerNodeProfile[];
  databases: PublicDatabaseProfile[];
  objectStorages: PublicObjectStorageProfile[];
  redis: PublicRedisCacheConfig;
  tunnel: PublicTunnelFailoverConfig;
  sotPriority: SotPriorityEntry[];
  schedulerPolicy: SchedulerPolicyConfig;
}

export interface LocalTelemetrySnapshot {
  hostname: string;
  platform: string;
  uptimeSec: number;
  totalMemBytes: number;
  freeMemBytes: number;
  usedMemPct: number;
  loadAvg1m: number;
  nodeVersion: string;
  pid: number;
  rssBytes: number;
  heapUsedBytes: number;
  appVersion: string;
  buildLockPresent: boolean;
  mysqlEnabled: boolean;
  u3Enabled: boolean;
  mysqlReachable: boolean;
  mysqlLatencyMs: number | null;
  mysqlTableCount: number | null;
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
    nodes: config.nodes,
    databases: config.databases.map(({ secretEnc, ...rest }) => ({
      ...rest,
      hasSecret: Boolean(secretEnc),
    })),
    objectStorages: config.objectStorages.map(({ accessKeyEnc, secretKeyEnc, ...rest }) => ({
      ...rest,
      hasAccessKey: Boolean(accessKeyEnc),
      hasSecretKey: Boolean(secretKeyEnc),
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
      nodes: Array.isArray(parsed.nodes) ? parsed.nodes : defaults.nodes,
      databases: Array.isArray(parsed.databases) ? parsed.databases : defaults.databases,
      objectStorages: Array.isArray(parsed.objectStorages) ? parsed.objectStorages : defaults.objectStorages,
      redis: { ...defaults.redis, ...(parsed.redis || {}) },
      tunnel: { ...defaults.tunnel, ...(parsed.tunnel || {}) },
      sotPriority: sanitizeSotPriority(parsed.sotPriority),
      schedulerPolicy: { ...defaults.schedulerPolicy, ...(parsed.schedulerPolicy || {}) },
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
    next.nodes = payload.nodes
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => ({
        id: cleanId(item.id, "node"),
        name: String(item.name || "Node").trim().slice(0, 80),
        role: item.role === "failover" || item.role === "lb_member" ? item.role : "primary",
        host: String(item.host || "").trim().slice(0, 200),
        egressIp: String(item.egressIp || "").trim().slice(0, 64),
        region: String(item.region || "").trim().slice(0, 48),
        healthUrl: String(item.healthUrl || "").trim().slice(0, 300),
        tunnelEnabled: item.tunnelEnabled !== false,
        enabled: item.enabled !== false,
        notes: String(item.notes || "").trim().slice(0, 300),
      }));
  }

  if (Array.isArray(payload.databases)) {
    const existingById = new Map(current.databases.map((db) => [db.id, db]));
    next.databases = payload.databases
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => {
        const id = cleanId(item.id, "db");
        const prev = existingById.get(id);
        const plainSecret = typeof item.secret === "string" ? item.secret : "";
        return {
          id,
          name: String(item.name || "Database").trim().slice(0, 80),
          engine: item.engine === "postgresql" ? "postgresql" : "mysql",
          host: String(item.host || "").trim().slice(0, 255),
          port: Math.min(65535, Math.max(1, Number(item.port || (item.engine === "postgresql" ? 5432 : 3306)))),
          database: String(item.database || "").trim().slice(0, 128),
          username: String(item.username || "").trim().slice(0, 128),
          secretEnc: plainSecret ? encryptServerSecret(plainSecret) : prev?.secretEnc,
          sslMode: item.sslMode === "disabled" || item.sslMode === "verify_ca" ? item.sslMode : "required",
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

  return next;
}

export async function collectLocalServerTelemetry(): Promise<LocalTelemetrySnapshot> {
  const totalMemBytes = os.totalmem();
  const freeMemBytes = os.freemem();
  const usedMemPct = totalMemBytes > 0 ? Math.round(((totalMemBytes - freeMemBytes) / totalMemBytes) * 100) : 0;
  const mem = process.memoryUsage();
  let appVersion = "unknown";
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8")) as { version?: string };
    if (pkg.version) appVersion = pkg.version;
  } catch {
  }

  const mysqlEnabled = isMysqlEnabled();
  let mysqlReachable = false;
  let mysqlLatencyMs: number | null = null;
  let mysqlTableCount: number | null = null;
  if (mysqlEnabled) {
    const started = Date.now();
    try {
      const pool = getMysqlPool();
      await pool.query("SELECT 1 AS ok");
      mysqlLatencyMs = Date.now() - started;
      mysqlReachable = true;
      const [rows] = await pool.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()",
      );
      mysqlTableCount = Number(rows[0]?.cnt || 0);
    } catch {
      mysqlLatencyMs = Date.now() - started;
      mysqlReachable = false;
    }
  }

  return {
    hostname: os.hostname(),
    platform: `${os.platform()}/${os.arch()}`,
    uptimeSec: Math.round(os.uptime()),
    totalMemBytes,
    freeMemBytes,
    usedMemPct,
    loadAvg1m: Number(os.loadavg()[0]?.toFixed(2) || 0),
    nodeVersion: process.version,
    pid: process.pid,
    rssBytes: mem.rss,
    heapUsedBytes: mem.heapUsed,
    appVersion,
    buildLockPresent: fs.existsSync("/tmp/co-sync.building"),
    mysqlEnabled,
    u3Enabled: isU3Enabled(),
    mysqlReachable,
    mysqlLatencyMs,
    mysqlTableCount,
    checkedAt: new Date().toISOString(),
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

export async function testDatabaseProfileConnection(profile: DatabaseProfile): Promise<ConnectionTestResult> {
  if (!profile.host) {
    return { ok: false, engine: profile.engine, latencyMs: 0, detail: "Host is required." };
  }
  if (profile.engine === "postgresql") {
    const tcp = await tcpProbe(profile.host, profile.port);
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
      connectTimeout: 8000,
      ssl: profile.sslMode === "disabled" ? undefined : { rejectUnauthorized: profile.sslMode === "verify_ca" },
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

export async function testRedisProfileConnection(redis: RedisCacheConfig): Promise<ConnectionTestResult> {
  if (!redis.host) {
    return { ok: false, engine: "redis", latencyMs: 0, detail: "Redis host is required." };
  }
  const tcp = await tcpProbe(redis.host, redis.port);
  return { ok: tcp.ok, engine: "redis", latencyMs: tcp.latencyMs, detail: tcp.detail };
}
