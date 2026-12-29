import fs from "node:fs";
import path from "node:path";
import { createCipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { validateSafeExternalUrl } from "@/lib/portal-vault-crypto.mjs";
import { recordErrorLog } from "@/lib/error-logger";
import {
  downloadWebhookProfilesBackupFromU3,
  isU3Enabled,
  uploadWebhookProfilesBackupToU3,
} from "@/lib/u3-storage";
import type { ScheduledJobWebhookTransform } from "@/lib/scheduled-jobs";

function encryptCallbackToken(plainToken: string): string {
  const clean = String(plainToken || "").trim();
  if (!clean) return "";
  const secret = String(
    process.env.CAREER_OPS_WEBHOOK_SECRET ||
      process.env.CAREER_OPS_VAULT_KEY ||
      process.env.ENCRYPTION_KEY ||
      "",
  ).trim();
  if (!secret) {
    throw new Error("Webhook token encryption requires CAREER_OPS_WEBHOOK_SECRET or CAREER_OPS_VAULT_KEY.");
  }
  const key = createHash("sha256").update(secret).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export type WebhookProfileRecord = {
  id: string;
  username: string;
  name: string;
  callbackUrl: string;
  callbackTokenEncrypted?: string;
  hasCallbackToken: boolean;
  deliveryMode: "per_run" | "per_job";
  matchPolicy: "new_only" | "all_matches";
  notifyOnEmpty: boolean;
  transform?: ScheduledJobWebhookTransform;
  moduleTags: string[];
  isActive: boolean;
  syncVersion: number;
  createdAt: string;
  updatedAt: string;
};

export type WebhookProfilePublic = Omit<WebhookProfileRecord, "callbackTokenEncrypted">;

type LocalSnapshot = {
  updatedAt: string;
  pendingMysqlSync: boolean;
  pendingU3Sync: boolean;
  deletedIds?: string[];
  profiles: WebhookProfileRecord[];
};

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export class WebhookProfileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookProfileValidationError";
  }
}

function safeUsername(username: string): string {
  return String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
}

function localFilePath(username: string): string {
  const root = resolveCodeRoot(process.cwd(), process.env);
  const safe = safeUsername(username);
  return path.join(root, "users", safe, ".career-ops-web", "webhook-profiles.json");
}

function toPublicProfile(record: WebhookProfileRecord): WebhookProfilePublic {
  const { callbackTokenEncrypted: _secret, ...pub } = record;
  return pub;
}

function readLocalSnapshot(username: string): LocalSnapshot {
  const file = localFilePath(username);
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<LocalSnapshot>;
    return {
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date(0).toISOString(),
      pendingMysqlSync: raw.pendingMysqlSync === true,
      pendingU3Sync: raw.pendingU3Sync === true,
      deletedIds: Array.isArray(raw.deletedIds) ? raw.deletedIds.map(String) : [],
      profiles: Array.isArray(raw.profiles) ? raw.profiles : [],
    };
  } catch {
    return {
      updatedAt: new Date(0).toISOString(),
      pendingMysqlSync: false,
      pendingU3Sync: false,
      deletedIds: [],
      profiles: [],
    };
  }
}

function writeLocalSnapshotAtomic(username: string, snapshot: LocalSnapshot): void {
  const file = localFilePath(username);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    fs.renameSync(tmp, file);
  } finally {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
    }
  }
}

function sanitizeTransform(raw: unknown): ScheduledJobWebhookTransform | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new WebhookProfileValidationError("Invalid transform configuration.");
  }
  const src = raw as Record<string, unknown>;
  const safeKey = (k: string) => /^[a-zA-Z0-9_.-]{1,64}$/.test(k) && !FORBIDDEN_KEYS.has(k);
  const out: ScheduledJobWebhookTransform = {};

  if (src.normalizer && typeof src.normalizer === "object" && !Array.isArray(src.normalizer)) {
    const n = src.normalizer as Record<string, unknown>;
    const mode = n.mode === "single_description" || n.mode === "off" ? n.mode : "strict_heading";
    out.normalizer = {
      mode,
      ...(Array.isArray(n.bulletDelimiters)
        ? { bulletDelimiters: n.bulletDelimiters.map((v) => String(v ?? "")).filter(Boolean).slice(0, 12) }
        : {}),
      ...(Array.isArray(n.applicationTriggers)
        ? { applicationTriggers: n.applicationTriggers.map((v) => String(v ?? "")).filter(Boolean).slice(0, 24) }
        : {}),
      ...(Array.isArray(n.headings)
        ? {
            headings: n.headings
              .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === "object" && !Array.isArray(h)))
              .slice(0, 20)
              .map((h) => ({
                sectionType: String(h.sectionType ?? h.section_type ?? "").trim().slice(0, 64),
                title: String(h.title ?? "").trim().slice(0, 100),
                aliases: Array.isArray(h.aliases)
                  ? h.aliases.map((a) => String(a ?? "").trim()).filter(Boolean).slice(0, 20)
                  : [],
              }))
              .filter((h) => h.sectionType && h.title && h.aliases.length > 0),
          }
        : {}),
      ...(n.fallbackSection && typeof n.fallbackSection === "object" && !Array.isArray(n.fallbackSection)
        ? {
            fallbackSection: {
              sectionType: String((n.fallbackSection as Record<string, unknown>).sectionType ?? "description").trim().slice(0, 64) || "description",
              title: String((n.fallbackSection as Record<string, unknown>).title ?? "Deskripsi Pekerjaan").trim().slice(0, 100) || "Deskripsi Pekerjaan",
            },
          }
        : {}),
    };
  }

  if (src.mapper && typeof src.mapper === "object" && !Array.isArray(src.mapper)) {
    const m = src.mapper as Record<string, unknown>;
    const fieldRenames: Record<string, string> = {};
    if (m.fieldRenames && typeof m.fieldRenames === "object" && !Array.isArray(m.fieldRenames)) {
      for (const [fk, tk] of Object.entries(m.fieldRenames as Record<string, unknown>).slice(0, 30)) {
        const target = String(tk ?? "").trim();
        if (safeKey(fk) && safeKey(target)) fieldRenames[fk] = target;
      }
    }
    const staticFields: Record<string, string | number | boolean> = {};
    if (m.staticFields && typeof m.staticFields === "object" && !Array.isArray(m.staticFields)) {
      for (const [sk, sv] of Object.entries(m.staticFields as Record<string, unknown>).slice(0, 30)) {
        if (!safeKey(sk) || sv === null || sv === undefined || typeof sv === "object") continue;
        staticFields[sk] = typeof sv === "boolean" || typeof sv === "number" ? sv : String(sv).trim().slice(0, 200);
      }
    }
    const includeFields = Array.isArray(m.includeFields)
      ? [...new Set(m.includeFields.map((v) => String(v ?? "").trim()).filter(safeKey))].slice(0, 40)
      : undefined;
    const safePath = (k: string) => /^[a-zA-Z0-9_.-]{1,128}$/.test(k) && !k.split(".").some((seg) => FORBIDDEN_KEYS.has(seg) || !seg);
    const nestedMappings: Record<string, string> = {};
    if (m.nestedMappings && typeof m.nestedMappings === "object" && !Array.isArray(m.nestedMappings)) {
      for (const [fk, tk] of Object.entries(m.nestedMappings as Record<string, unknown>).slice(0, 30)) {
        const target = String(tk ?? "").trim();
        if (safePath(fk) && safePath(target)) nestedMappings[fk] = target;
      }
    }
    const allowedTypes = new Set(["string", "number", "boolean", "iso_date", "first_string", "array"]);
    const fieldTypes: Record<string, "string" | "number" | "boolean" | "iso_date" | "first_string" | "array"> = {};
    if (m.fieldTypes && typeof m.fieldTypes === "object" && !Array.isArray(m.fieldTypes)) {
      for (const [fk, tv] of Object.entries(m.fieldTypes as Record<string, unknown>).slice(0, 30)) {
        const ct = String(tv ?? "").trim().toLowerCase();
        if (safePath(fk) && allowedTypes.has(ct)) fieldTypes[fk] = ct as "string" | "number" | "boolean" | "iso_date" | "first_string" | "array";
      }
    }
    const sectionSchema: Record<string, string> = {};
    if (m.sectionSchema && typeof m.sectionSchema === "object" && !Array.isArray(m.sectionSchema)) {
      for (const [sk, sv] of Object.entries(m.sectionSchema as Record<string, unknown>).slice(0, 12)) {
        const target = String(sv ?? "").trim();
        if (safeKey(sk) && safeKey(target)) sectionSchema[sk] = target;
      }
    }
    out.mapper = {
      splitUrlArray: m.splitUrlArray !== false,
      mapCustomCategory: m.mapCustomCategory !== false,
      ...(Object.keys(nestedMappings).length > 0 ? { nestedMappings } : {}),
      ...(Object.keys(fieldTypes).length > 0 ? { fieldTypes } : {}),
      ...(Object.keys(sectionSchema).length > 0 ? { sectionSchema } : {}),
      ...(Object.keys(fieldRenames).length > 0 ? { fieldRenames } : {}),
      ...(includeFields && includeFields.length > 0 ? { includeFields } : {}),
      ...(Object.keys(staticFields).length > 0 ? { staticFields } : {}),
    };
  }

  return out;
}

export const DEFAULT_WEBHOOK_MODULE_TAGS = ["scheduled_scans", "portal_extraction", "automation_error", "general"] as const;

function sanitizeModuleTags(raw: unknown, fallback: string[] = ["scheduled_scans"]): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(",")
      : [];
  const cleaned = [
    ...new Set(
      list
        .map((v) => String(v ?? "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "_"))
        .filter((v) => v.length >= 2 && v.length <= 40),
    ),
  ].slice(0, 12);
  return cleaned.length > 0 ? cleaned : [...fallback];
}

function rowToRecord(row: Record<string, unknown>): WebhookProfileRecord {
  let transform: ScheduledJobWebhookTransform | undefined;
  if (row.transform_json) {
    try {
      transform = typeof row.transform_json === "string"
        ? (JSON.parse(row.transform_json) as ScheduledJobWebhookTransform)
        : (row.transform_json as ScheduledJobWebhookTransform);
    } catch {
      transform = undefined;
    }
  }
  let moduleTags: string[] = ["scheduled_scans"];
  if (row.module_tags) {
    try {
      const parsed = typeof row.module_tags === "string" ? JSON.parse(row.module_tags) : row.module_tags;
      moduleTags = sanitizeModuleTags(parsed);
    } catch {
      moduleTags = ["scheduled_scans"];
    }
  }
  const encrypted = row.callback_token_encrypted ? String(row.callback_token_encrypted) : undefined;
  return {
    id: String(row.id),
    username: String(row.username),
    name: String(row.name),
    callbackUrl: String(row.callback_url),
    ...(encrypted ? { callbackTokenEncrypted: encrypted } : {}),
    hasCallbackToken: Boolean(row.has_callback_token) || Boolean(encrypted),
    deliveryMode: row.delivery_mode === "per_job" ? "per_job" : "per_run",
    matchPolicy: row.match_policy === "all_matches" ? "all_matches" : "new_only",
    notifyOnEmpty: Boolean(row.notify_on_empty),
    ...(transform ? { transform } : {}),
    moduleTags,
    isActive: row.is_active === undefined ? true : Boolean(row.is_active),
    syncVersion: Number(row.sync_version || 0),
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date().toISOString(),
  };
}

async function upsertProfileToMysql(
  record: WebhookProfileRecord,
  options: { preserveExistingToken?: boolean } = {},
): Promise<void> {
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const preserveToken = options.preserveExistingToken === true;
  const tokenUpdateClause = preserveToken
    ? ""
    : `
       callback_token_encrypted = VALUES(callback_token_encrypted),
       has_callback_token = VALUES(has_callback_token),`;
  await pool.execute(
    `INSERT INTO co_webhook_profiles
       (id, username, name, callback_url, callback_token_encrypted, has_callback_token, delivery_mode, match_policy, notify_on_empty, transform_json, module_tags, is_active, sync_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       name = VALUES(name),
       callback_url = VALUES(callback_url),${tokenUpdateClause}
       delivery_mode = VALUES(delivery_mode),
       match_policy = VALUES(match_policy),
       notify_on_empty = VALUES(notify_on_empty),
       transform_json = VALUES(transform_json),
       module_tags = VALUES(module_tags),
       is_active = VALUES(is_active),
       sync_version = VALUES(sync_version)`,
    [
      record.id,
      record.username,
      record.name,
      record.callbackUrl,
      record.callbackTokenEncrypted || null,
      record.hasCallbackToken ? 1 : 0,
      record.deliveryMode,
      record.matchPolicy,
      record.notifyOnEmpty ? 1 : 0,
      record.transform ? JSON.stringify(record.transform) : null,
      JSON.stringify(sanitizeModuleTags(record.moduleTags)),
      record.isActive ? 1 : 0,
      record.syncVersion,
    ],
  );
}

async function deleteProfileFromMysql(username: string, id: string): Promise<void> {
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.execute(`DELETE FROM co_webhook_profiles WHERE username = ? AND id = ?`, [username, id]);
}

async function fetchProfilesFromMysql(username: string): Promise<WebhookProfileRecord[]> {
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [rows] = await pool.execute(
    `SELECT * FROM co_webhook_profiles WHERE username = ? ORDER BY updated_at DESC`,
    [username],
  );
  return (Array.isArray(rows) ? rows : []).map((r) => rowToRecord(r as Record<string, unknown>));
}

async function reconcilePendingSync(username: string, local: LocalSnapshot): Promise<LocalSnapshot> {
  let next = { ...local };
  if (next.pendingMysqlSync && isMysqlEnabled()) {
    try {
      for (const delId of next.deletedIds || []) {
        await deleteProfileFromMysql(username, delId);
      }
      for (const profile of next.profiles) {
        await upsertProfileToMysql(profile);
      }
      next.pendingMysqlSync = false;
      next.deletedIds = [];
      writeLocalSnapshotAtomic(username, next);
    } catch {
    }
  }
  if (next.pendingU3Sync && isU3Enabled()) {
    const ok = await uploadWebhookProfilesBackupToU3(username, JSON.stringify({
      updatedAt: next.updatedAt,
      profiles: next.profiles,
    }));
    if (ok) {
      next.pendingU3Sync = false;
      writeLocalSnapshotAtomic(username, next);
    }
  }
  return next;
}

function filterByScope(profiles: WebhookProfilePublic[], scope?: string): WebhookProfilePublic[] {
  const cleanScope = String(scope || "").trim().toLowerCase();
  if (!cleanScope || cleanScope === "all") return profiles;
  return profiles.filter((p) => {
    const tags = Array.isArray(p.moduleTags) && p.moduleTags.length > 0 ? p.moduleTags : ["scheduled_scans"];
    return tags.includes(cleanScope) || tags.includes("all") || tags.includes("general");
  });
}

export async function listWebhookProfiles(username: string, options?: { scope?: string }): Promise<{
  profiles: WebhookProfilePublic[];
  source: "mysql" | "u3" | "local";
  pendingMysqlSync: boolean;
  pendingU3Sync: boolean;
}> {
  const safe = safeUsername(username);
  if (!safe) return { profiles: [], source: "local", pendingMysqlSync: false, pendingU3Sync: false };

  let local = await reconcilePendingSync(safe, readLocalSnapshot(safe));

  if (isMysqlEnabled() && !local.pendingMysqlSync) {
    try {
      const mysqlProfiles = await fetchProfilesFromMysql(safe);
      if (mysqlProfiles.length > 0) {
        const snapshot: LocalSnapshot = {
          updatedAt: new Date().toISOString(),
          pendingMysqlSync: false,
          pendingU3Sync: local.pendingU3Sync,
          deletedIds: [],
          profiles: mysqlProfiles,
        };
        writeLocalSnapshotAtomic(safe, snapshot);
        return {
          profiles: filterByScope(mysqlProfiles.map(toPublicProfile), options?.scope),
          source: "mysql",
          pendingMysqlSync: false,
          pendingU3Sync: snapshot.pendingU3Sync,
        };
      }

      const deletedSet = new Set(local.deletedIds || []);
      let recoveredProfiles: WebhookProfileRecord[] = [];
      let recoveredSource: "u3" | "local" | null = null;

      if (isU3Enabled()) {
        const rawBackup = await downloadWebhookProfilesBackupFromU3(safe);
        if (rawBackup) {
          try {
            const parsed = JSON.parse(rawBackup) as { profiles?: WebhookProfileRecord[] };
            if (Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
              recoveredProfiles = parsed.profiles.filter((item) => item && item.id && !deletedSet.has(item.id));
              if (recoveredProfiles.length > 0) recoveredSource = "u3";
            }
          } catch {
          }
        }
      }

      if (recoveredProfiles.length === 0 && local.profiles.length > 0) {
        recoveredProfiles = local.profiles.filter((item) => item && item.id && !deletedSet.has(item.id));
        if (recoveredProfiles.length > 0) recoveredSource = "local";
      }

      if (recoveredProfiles.length > 0 && recoveredSource) {
        let allSynced = true;
        for (const profile of recoveredProfiles) {
          try {
            await upsertProfileToMysql(profile);
          } catch (syncErr) {
            allSynced = false;
            void recordErrorLog({
              source: "webhook-profiles-store",
              username: safe,
              error: syncErr,
              context: { operation: "hydrate_mysql_from_backup", from: recoveredSource, profileId: profile.id },
            });
          }
        }
        const hydratedSnapshot: LocalSnapshot = {
          updatedAt: new Date().toISOString(),
          pendingMysqlSync: !allSynced,
          pendingU3Sync: local.pendingU3Sync,
          deletedIds: local.deletedIds,
          profiles: recoveredProfiles,
        };
        writeLocalSnapshotAtomic(safe, hydratedSnapshot);
        return {
          profiles: filterByScope(recoveredProfiles.map(toPublicProfile), options?.scope),
          source: recoveredSource,
          pendingMysqlSync: hydratedSnapshot.pendingMysqlSync,
          pendingU3Sync: hydratedSnapshot.pendingU3Sync,
        };
      }

      return {
        profiles: [],
        source: "mysql",
        pendingMysqlSync: false,
        pendingU3Sync: local.pendingU3Sync,
      };
    } catch (err) {
      void recordErrorLog({
        source: "webhook-profiles-store",
        username: safe,
        error: err,
        context: { operation: "list_mysql_fallback" },
      });
    }
  }

  if (isU3Enabled()) {
    const rawBackup = await downloadWebhookProfilesBackupFromU3(safe);
    if (rawBackup) {
      try {
        const parsed = JSON.parse(rawBackup) as { profiles?: WebhookProfileRecord[] };
        if (Array.isArray(parsed.profiles) && !local.pendingMysqlSync) {
          local = {
            updatedAt: new Date().toISOString(),
            pendingMysqlSync: false,
            pendingU3Sync: false,
            deletedIds: [],
            profiles: parsed.profiles,
          };
          writeLocalSnapshotAtomic(safe, local);
          return {
            profiles: filterByScope(parsed.profiles.map(toPublicProfile), options?.scope),
            source: "u3",
            pendingMysqlSync: false,
            pendingU3Sync: false,
          };
        }
      } catch {
      }
    }
  }

  return {
    profiles: filterByScope(local.profiles.map(toPublicProfile), options?.scope),
    source: "local",
    pendingMysqlSync: local.pendingMysqlSync,
    pendingU3Sync: local.pendingU3Sync,
  };
}

export async function getWebhookProfileRecord(username: string, id: string): Promise<WebhookProfileRecord | null> {
  const safe = safeUsername(username);
  if (!safe || !SAFE_ID_RE.test(id)) return null;
  if (isMysqlEnabled()) {
    try {
      const profiles = await fetchProfilesFromMysql(safe);
      const found = profiles.find((p) => p.id === id);
      if (found) return found;
    } catch (err) {
      void recordErrorLog({
        source: "webhook-profiles-store",
        username: safe,
        error: err,
        context: { operation: "get_profile_mysql_failed", profileId: id },
      });
    }
  }
  const local = readLocalSnapshot(safe);
  return local.profiles.find((p) => p.id === id) || null;
}

export async function saveWebhookProfile(
  username: string,
  input: Record<string, unknown>,
  existingId?: string,
): Promise<{ profile: WebhookProfilePublic; source: "mysql" | "local"; pendingMysqlSync: boolean; pendingU3Sync: boolean }> {
  const safe = safeUsername(username);
  if (!safe) throw new WebhookProfileValidationError("Invalid user context.");

  const existing = existingId ? await getWebhookProfileRecord(safe, existingId) : null;
  if (existingId && !existing) {
    throw new WebhookProfileValidationError("Webhook profile not found.");
  }

  const name = String(input.name ?? existing?.name ?? "").trim().slice(0, 120);
  if (!name) throw new WebhookProfileValidationError("Profile name is required.");

  const rawUrl = String(input.callbackUrl ?? existing?.callbackUrl ?? "").trim();
  const check = validateSafeExternalUrl(rawUrl, {
    allowPrivate: process.env.CAREER_OPS_ALLOW_PRIVATE_CALLBACK === "1",
  }) as { ok: boolean; url?: string; error?: string };
  if (!check.ok || !check.url) {
    throw new WebhookProfileValidationError(`Invalid callback URL: ${check.error || "URL not allowed"}`);
  }

  const clearToken = input.clearCallbackToken === true;
  const incomingToken = typeof input.callbackToken === "string" ? input.callbackToken.trim() : "";
  const preserveExistingToken = Boolean(existing) && !clearToken && !incomingToken;
  let encryptedToken = clearToken ? undefined : existing?.callbackTokenEncrypted;
  if (incomingToken) {
    try {
      encryptedToken = encryptCallbackToken(incomingToken);
    } catch (err) {
      throw new WebhookProfileValidationError(
        err instanceof Error ? err.message : "Failed to encrypt callback token.",
      );
    }
  }

  const now = new Date().toISOString();
  const record: WebhookProfileRecord = {
    id: existing?.id || `whp_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
    username: safe,
    name,
    callbackUrl: check.url,
    ...(encryptedToken ? { callbackTokenEncrypted: encryptedToken } : {}),
    hasCallbackToken: preserveExistingToken ? Boolean(existing?.hasCallbackToken || encryptedToken) : Boolean(encryptedToken),
    deliveryMode: input.deliveryMode === "per_job" ? "per_job" : input.deliveryMode === "per_run" ? "per_run" : (existing?.deliveryMode || "per_run"),
    matchPolicy: input.matchPolicy === "all_matches" ? "all_matches" : input.matchPolicy === "new_only" ? "new_only" : (existing?.matchPolicy || "new_only"),
    notifyOnEmpty: input.notifyOnEmpty !== undefined ? input.notifyOnEmpty === true : Boolean(existing?.notifyOnEmpty),
    transform: input.transform !== undefined ? sanitizeTransform(input.transform) : existing?.transform,
    moduleTags: input.moduleTags !== undefined ? sanitizeModuleTags(input.moduleTags, existing?.moduleTags || ["scheduled_scans"]) : (existing?.moduleTags || ["scheduled_scans"]),
    isActive: input.isActive !== undefined ? input.isActive !== false : (existing?.isActive ?? true),
    syncVersion: Date.now(),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  let mysqlOk = false;
  if (isMysqlEnabled()) {
    try {
      await upsertProfileToMysql(record, { preserveExistingToken });
      mysqlOk = true;
    } catch (err) {
      void recordErrorLog({
        source: "webhook-profiles-store",
        username: safe,
        error: err,
        context: { operation: "upsert_mysql_failed", profileId: record.id },
      });
    }
  }

  const local = readLocalSnapshot(safe);
  const nextProfiles = [...local.profiles.filter((p) => p.id !== record.id), record];
  nextProfiles.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  let u3Ok = false;
  if (isU3Enabled()) {
    u3Ok = await uploadWebhookProfilesBackupToU3(safe, JSON.stringify({
      updatedAt: now,
      profiles: nextProfiles,
    }));
  }

  const snapshot: LocalSnapshot = {
    updatedAt: now,
    pendingMysqlSync: isMysqlEnabled() ? !mysqlOk : false,
    pendingU3Sync: isU3Enabled() ? !u3Ok : false,
    deletedIds: (local.deletedIds || []).filter((id) => id !== record.id),
    profiles: nextProfiles,
  };
  writeLocalSnapshotAtomic(safe, snapshot);

  return {
    profile: toPublicProfile(record),
    source: mysqlOk ? "mysql" : "local",
    pendingMysqlSync: snapshot.pendingMysqlSync,
    pendingU3Sync: snapshot.pendingU3Sync,
  };
}

export async function deleteWebhookProfile(username: string, id: string): Promise<boolean> {
  const safe = safeUsername(username);
  if (!safe || !SAFE_ID_RE.test(id)) return false;

  let mysqlOk = false;
  if (isMysqlEnabled()) {
    try {
      await deleteProfileFromMysql(safe, id);
      mysqlOk = true;
    } catch (err) {
      void recordErrorLog({
        source: "webhook-profiles-store",
        username: safe,
        error: err,
        context: { operation: "delete_mysql_failed", profileId: id },
      });
    }
  }

  const local = readLocalSnapshot(safe);
  const nextProfiles = local.profiles.filter((p) => p.id !== id);
  const deletedIds = mysqlOk ? (local.deletedIds || []) : [...new Set([...(local.deletedIds || []), id])];
  const now = new Date().toISOString();

  let u3Ok = false;
  if (isU3Enabled()) {
    u3Ok = await uploadWebhookProfilesBackupToU3(safe, JSON.stringify({
      updatedAt: now,
      profiles: nextProfiles,
    }));
  }

  writeLocalSnapshotAtomic(safe, {
    updatedAt: now,
    pendingMysqlSync: isMysqlEnabled() ? !mysqlOk : false,
    pendingU3Sync: isU3Enabled() ? !u3Ok : false,
    deletedIds,
    profiles: nextProfiles,
  });

  return true;
}
