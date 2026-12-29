import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";

export interface ActivePrimaryDatabaseResolved {
  id: string;
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  poolSize: number;
  sslMode: "disabled" | "required" | "verify_ca" | "verify_identity";
  ssl?: Record<string, unknown>;
  signature: string;
}

export interface ActivePrimaryStorageResolved {
  id: string;
  provider: string;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  signature: string;
}

export function getServerControlConfigPath(): string {
  const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || resolveCodeRoot(process.cwd(), process.env);
  return path.join(dataRoot, ".career-ops-web", "server-control-config.json");
}

export function decryptVaultSecret(encoded?: string): string {
  if (!encoded || !encoded.startsWith("v1:")) return "";
  const rawKey = (process.env.CAREER_OPS_VAULT_KEY || "").trim();
  if (!rawKey) return "";
  const parts = encoded.split(":");
  if (parts.length !== 4) return "";
  try {
    const key = crypto.createHash("sha256").update(rawKey, "utf8").digest();
    const iv = Buffer.from(parts[1], "base64");
    const tag = Buffer.from(parts[2], "base64");
    const ciphertext = Buffer.from(parts[3], "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export function buildSslOptionsForProfile(
  sslMode: "disabled" | "required" | "verify_ca" | "verify_identity",
  caCertPemEnc?: string,
): Record<string, unknown> | undefined {
  if (sslMode === "disabled") return undefined;
  if (sslMode === "required") return { rejectUnauthorized: false };
  const caPem = caCertPemEnc ? decryptVaultSecret(caCertPemEnc).trim() : "";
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

function readRawServerControlJson(): Record<string, unknown> | null {
  try {
    const filePath = getServerControlConfigPath();
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function readActivePrimaryDatabaseProfile(): ActivePrimaryDatabaseResolved | null {
  const cfg = readRawServerControlJson();
  if (!cfg) return null;
  const activeId = typeof cfg.activePrimaryDatabaseId === "string" ? cfg.activePrimaryDatabaseId.trim() : "";
  if (!activeId) return null;
  const list = Array.isArray(cfg.databases) ? cfg.databases : [];
  const item = list.find(
    (d): d is Record<string, unknown> =>
      Boolean(d && typeof d === "object" && (d as Record<string, unknown>).id === activeId),
  );
  if (!item || item.enabled === false) return null;
  if (item.engine !== "mysql") return null;

  const host = String(item.host || "").trim();
  const database = String(item.database || "").trim();
  const user = String(item.username || "").trim();
  if (!host || !database || !user) return null;

  const password = decryptVaultSecret(typeof item.secretEnc === "string" ? item.secretEnc : undefined);
  const rawSsl = String(item.sslMode || "required");
  const sslMode: "disabled" | "required" | "verify_ca" | "verify_identity" =
    rawSsl === "disabled" || rawSsl === "verify_ca" || rawSsl === "verify_identity" ? rawSsl : "required";
  const caCertPemEnc = typeof item.caCertPemEnc === "string" ? item.caCertPemEnc : undefined;
  const port = Math.min(65535, Math.max(1, Number(item.port || 3306)));
  const poolSize = Math.min(50, Math.max(1, Number(item.poolSize || 5)));

  const sigHash = crypto
    .createHash("sha256")
    .update(`${activeId}|${host}|${port}|${database}|${user}|${password}|${sslMode}|${caCertPemEnc || ""}|${poolSize}`)
    .digest("hex")
    .slice(0, 16);

  return {
    id: activeId,
    host,
    port,
    user,
    password,
    database,
    poolSize,
    sslMode,
    ssl: buildSslOptionsForProfile(sslMode, caCertPemEnc),
    signature: `profile:${activeId}:${sigHash}`,
  };
}

export function readActivePrimaryStorageProfile(): ActivePrimaryStorageResolved | null {
  const cfg = readRawServerControlJson();
  if (!cfg) return null;
  const activeId = typeof cfg.activePrimaryStorageId === "string" ? cfg.activePrimaryStorageId.trim() : "";
  if (!activeId) return null;
  const list = Array.isArray(cfg.objectStorages) ? cfg.objectStorages : [];
  const item = list.find(
    (s): s is Record<string, unknown> =>
      Boolean(s && typeof s === "object" && (s as Record<string, unknown>).id === activeId),
  );
  if (!item || item.enabled === false) return null;

  const endpoint = String(item.endpoint || "").trim();
  const region = String(item.region || "auto").trim() || "auto";
  const bucket = String(item.bucket || "").trim();
  const accessKeyId = decryptVaultSecret(typeof item.accessKeyEnc === "string" ? item.accessKeyEnc : undefined).trim();
  const secretAccessKey = decryptVaultSecret(typeof item.secretKeyEnc === "string" ? item.secretKeyEnc : undefined).trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;

  const sigHash = crypto
    .createHash("sha256")
    .update(`${activeId}|${endpoint}|${region}|${bucket}|${accessKeyId}|${secretAccessKey}`)
    .digest("hex")
    .slice(0, 16);

  return {
    id: activeId,
    provider: String(item.provider || "u3"),
    endpoint,
    region,
    bucket,
    accessKeyId,
    secretAccessKey,
    signature: `profile:${activeId}:${sigHash}`,
  };
}
