import { createHash } from "node:crypto";
import fs from "node:fs";
import * as yaml from "js-yaml";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { recordErrorLog } from "@/lib/error-logger";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import {
  downloadPortalsYamlBackupFromU3,
  isU3Enabled,
  uploadPortalsYamlBackupToU3,
} from "@/lib/u3-storage";

export type PortalsMysqlRecord = {
  yamlContent: string;
  contentHash: string;
  updatedAt: number;
};

export type PortalExtractionRow = {
  portalId: string;
  portalName: string;
  careersUrl: string;
  provider: string;
  enabled: boolean;
  extractionMode: string;
  extractionVersion: number;
  extractionJson: string;
};

function normalizeOwner(username?: string | null): string {
  const clean = String(username || "default").trim().toLowerCase();
  return clean || "default";
}

function stablePortalId(entry: Record<string, unknown>): string {
  const existing = typeof entry.id === "string" ? entry.id.trim() : "";
  if (existing && /^[a-zA-Z0-9_-]{3,80}$/.test(existing)) return existing;
  const name = String(entry.name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const careersUrl = String(entry.careers_url ?? entry.api ?? "").trim().toLowerCase();
  const provider = String(entry.provider ?? "auto").trim().toLowerCase();
  const hash = createHash("sha256").update(`${name}|${careersUrl}|${provider}`).digest("hex").slice(0, 12);
  return `portal_${hash}`;
}

export function extractPortalExtractionsFromYaml(yamlText: string): PortalExtractionRow[] {
  if (!yamlText || !yamlText.trim()) return [];
  let doc: unknown;
  try {
    doc = yaml.load(yamlText);
  } catch {
    return [];
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return [];
  const companies = (doc as Record<string, unknown>).tracked_companies;
  if (!Array.isArray(companies)) return [];
  const rows: PortalExtractionRow[] = [];
  for (const raw of companies) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    const ext = entry.extraction;
    if (!ext || typeof ext !== "object" || Array.isArray(ext)) continue;
    const extObj = ext as Record<string, unknown>;
    const portalId = stablePortalId(entry);
    const portalName = String(entry.name || portalId).trim().slice(0, 160);
    const careersUrl = String(entry.careers_url || entry.api || "").trim();
    const provider = String(entry.provider || "generic-web").trim().slice(0, 64);
    const enabled = entry.enabled !== false;
    const extractionMode = String(extObj.mode || "schema").trim().slice(0, 32);
    const extractionVersion = Math.max(1, Number(extObj.version) || 1);
    rows.push({
      portalId,
      portalName,
      careersUrl,
      provider,
      enabled,
      extractionMode,
      extractionVersion,
      extractionJson: JSON.stringify(extObj),
    });
  }
  return rows;
}

export function computePortalsYamlHash(yamlText: string): string {
  return createHash("sha256").update(String(yamlText || ""), "utf8").digest("hex");
}

export async function syncPortalExtractionsToMysql(username: string, yamlText: string): Promise<number> {
  if (!isMysqlEnabled()) return 0;
  const owner = normalizeOwner(username);
  const rows = extractPortalExtractionsFromYaml(yamlText);
  if (rows.length === 0) return 0;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const now = Date.now();
  for (const row of rows) {
    const id = `${owner}:${row.portalId}`.slice(0, 191);
    await pool.execute(
      `INSERT INTO co_portal_extractions (id, owner_username, portal_id, portal_name, careers_url, provider, enabled, extraction_mode, extraction_version, extraction_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         portal_name = VALUES(portal_name),
         careers_url = VALUES(careers_url),
         provider = VALUES(provider),
         enabled = VALUES(enabled),
         extraction_mode = VALUES(extraction_mode),
         extraction_version = VALUES(extraction_version),
         extraction_json = VALUES(extraction_json),
         updated_at = VALUES(updated_at)`,
      [
        id,
        owner,
        row.portalId,
        row.portalName,
        row.careersUrl,
        row.provider,
        row.enabled ? 1 : 0,
        row.extractionMode,
        row.extractionVersion,
        row.extractionJson,
        now,
      ],
    );
    if (row.careersUrl && row.portalName) {
      await pool.execute(
        `DELETE FROM co_portal_extractions
         WHERE owner_username = ?
           AND LOWER(careers_url) = LOWER(?)
           AND portal_id <> ?`,
        [owner, row.careersUrl, row.portalId],
      ).catch(() => {});
      await pool.execute(
        `UPDATE co_user_portals
         SET display_name = ?,
             provider = ?,
             enabled = ?,
             synced_at = ?
         WHERE owner_username = ?
           AND LOWER(careers_url) = LOWER(?)`,
        [row.portalName, row.provider, row.enabled ? 1 : 0, now, owner, row.careersUrl],
      ).catch(() => {});
    }
  }
  return rows.length;
}

export async function loadPortalsYamlFromMysql(username: string): Promise<PortalsMysqlRecord | null> {
  const owner = normalizeOwner(username);
  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      const [rows] = await pool.query(
        "SELECT yaml_content, content_hash, updated_at FROM co_user_portals_config WHERE owner_username = ? LIMIT 1",
        [owner],
      );
      if (Array.isArray(rows) && rows.length > 0) {
        const row = rows[0] as Record<string, unknown>;
        const yamlContent = String(row.yaml_content || "");
        if (yamlContent.trim()) {
          return {
            yamlContent,
            contentHash: String(row.content_hash || computePortalsYamlHash(yamlContent)),
            updatedAt: Number(row.updated_at || 0),
          };
        }
      }
    } catch (error) {
      void recordErrorLog({
        source: "portals-mysql-store",
        username: owner,
        error,
        context: { operation: "load_portals_yaml_mysql" },
      });
    }
  }

  // Secondary tier: restore from U3 backup if available
  if (isU3Enabled()) {
    const u3Yaml = await downloadPortalsYamlBackupFromU3(owner);
    if (u3Yaml && u3Yaml.trim()) {
      return {
        yamlContent: u3Yaml,
        contentHash: computePortalsYamlHash(u3Yaml),
        updatedAt: Date.now(),
      };
    }
  }

  return null;
}

export async function savePortalsYamlToMysql(username: string, yamlText: string): Promise<{ saved: boolean; hash: string; extractionsSynced: number }> {
  const hash = computePortalsYamlHash(yamlText);
  const owner = normalizeOwner(username);
  let savedMysql = false;
  let extractionsSynced = 0;

  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO co_user_portals_config (owner_username, yaml_content, content_hash, updated_at)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           yaml_content = VALUES(yaml_content),
           content_hash = VALUES(content_hash),
           updated_at = VALUES(updated_at)`,
        [owner, yamlText, hash, Date.now()],
      );
      extractionsSynced = await syncPortalExtractionsToMysql(owner, yamlText);
      savedMysql = true;
    } catch (error) {
      void recordErrorLog({
        source: "portals-mysql-store",
        username: owner,
        error,
        context: { operation: "save_portals_yaml_mysql" },
      });
    }
  }

  // Secondary backup tier: mirror YAML to U3 object storage
  if (isU3Enabled()) {
    await uploadPortalsYamlBackupToU3(owner, yamlText);
  }

  return { saved: savedMysql, hash, extractionsSynced };
}

/**
 * Keep local portals.yml synchronized with MySQL (single source of truth).
 * - Protects existing local extraction configs: if local has extraction entries
 *   and MySQL is empty or has none yet, promotes local to MySQL automatically.
 * - Otherwise if MySQL differs from local (or local is missing), writes MySQL
 *   content through to local disk and ensures co_portal_extractions is populated.
 */

export async function loadPortalExtractionsFromMysql(username: string): Promise<Array<PortalExtractionRow & { updatedAt: number }>> {
  if (!isMysqlEnabled()) return [];
  const owner = normalizeOwner(username);
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT portal_id, portal_name, careers_url, provider, enabled, extraction_mode, extraction_version, extraction_json, updated_at
     FROM co_portal_extractions
     WHERE owner_username = ?
     ORDER BY updated_at DESC`,
    [owner],
  );
  if (!Array.isArray(rows) || rows.length === 0) return [];
  return (rows as Array<Record<string, unknown>>).map((r) => ({
    portalId: String(r.portal_id || ""),
    portalName: String(r.portal_name || ""),
    careersUrl: String(r.careers_url || ""),
    provider: String(r.provider || "generic-web"),
    enabled: Number(r.enabled ?? 1) !== 0,
    extractionMode: String(r.extraction_mode || "schema"),
    extractionVersion: Math.max(1, Number(r.extraction_version || 1)),
    extractionJson: String(r.extraction_json || "{}"),
    updatedAt: Number(r.updated_at || 0),
  }));
}

function normalizeUrlKey(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    u.hash = "";
    return u.toString().toLowerCase().replace(/\/+$/, "");
  } catch {
    return s.toLowerCase().replace(/\/+$/, "");
  }
}

export async function mergeExtractionsFromMysqlIntoDoc(
  username: string,
  doc: Record<string, unknown>,
): Promise<{ doc: Record<string, unknown>; mergedCount: number }> {
  if (!isMysqlEnabled()) return { doc, mergedCount: 0 };
  const extRows = await loadPortalExtractionsFromMysql(username);
  if (extRows.length === 0) return { doc, mergedCount: 0 };

  const byId = new Map<string, PortalExtractionRow & { updatedAt: number }>();
  const byUrl = new Map<string, PortalExtractionRow & { updatedAt: number }>();
  for (const row of extRows) {
    if (row.portalId) byId.set(row.portalId, row);
    const uKey = normalizeUrlKey(row.careersUrl);
    if (uKey && !byUrl.has(uKey)) byUrl.set(uKey, row);
  }

  const list = Array.isArray(doc.tracked_companies) ? [...doc.tracked_companies] : [];
  let mergedCount = 0;

  for (let i = 0; i < list.length; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const entry = { ...(raw as Record<string, unknown>) };
    const pid = stablePortalId(entry);
    const uKey = normalizeUrlKey(entry.careers_url || entry.api);
    const match = byId.get(pid) || (uKey ? byUrl.get(uKey) : undefined);
    if (!match) continue;

    let parsedExt: Record<string, unknown> | null = null;
    try {
      const p = JSON.parse(match.extractionJson);
      if (p && typeof p === "object" && !Array.isArray(p)) parsedExt = p as Record<string, unknown>;
    } catch {
      parsedExt = null;
    }
    if (!parsedExt) continue;

    const currentExt = entry.extraction && typeof entry.extraction === "object" && !Array.isArray(entry.extraction)
      ? (entry.extraction as Record<string, unknown>)
      : null;
    const currentVer = currentExt ? Number(currentExt.version) || 0 : 0;
    const remoteVer = Number(parsedExt.version) || match.extractionVersion || 0;

    if (!currentExt || remoteVer >= currentVer) {
      entry.id = entry.id || match.portalId || pid;
      entry.extraction = parsedExt;
      list[i] = entry;
      mergedCount += 1;
    }
  }

  return { doc: { ...doc, tracked_companies: list }, mergedCount };
}

function maxExtractionVersion(yamlText: string): number {
  const rows = extractPortalExtractionsFromYaml(yamlText);
  let max = 0;
  for (const r of rows) {
    if (r.extractionVersion > max) max = r.extractionVersion;
  }
  return max;
}

export async function syncPortalsYamlOnRead(
  username: string,
  localFile: string,
): Promise<{ source: "mysql" | "local-seeded" | "local-only"; updatedLocal: boolean }> {
  if (!isMysqlEnabled()) {
    return { source: "local-only", updatedLocal: false };
  }
  try {
    const remote = await loadPortalsYamlFromMysql(username);
    const localExists = fs.existsSync(localFile);
    const localContent = localExists ? fs.readFileSync(localFile, "utf8") : "";
    const localHash = localExists ? computePortalsYamlHash(localContent) : "";
    const localExtCount = localExists ? extractPortalExtractionsFromYaml(localContent).length : 0;

    if (remote) {
      const remoteExtCount = extractPortalExtractionsFromYaml(remote.yamlContent).length;
      const localMaxVer = localExists ? maxExtractionVersion(localContent) : 0;
      const remoteMaxVer = maxExtractionVersion(remote.yamlContent);
      if (
        localExists &&
        localExtCount > 0 &&
        (remoteExtCount === 0 || localMaxVer > remoteMaxVer)
      ) {
        await savePortalsYamlToMysql(username, localContent);
        return { source: "local-seeded", updatedLocal: false };
      }
      if (!localExists || localHash !== remote.contentHash) {
        atomicWriteWithBackup(localFile, remote.yamlContent);
        await syncPortalExtractionsToMysql(username, remote.yamlContent);
        return { source: "mysql", updatedLocal: true };
      }
      if (remoteExtCount > 0) {
        await syncPortalExtractionsToMysql(username, remote.yamlContent);
      }
      return { source: "mysql", updatedLocal: false };
    }

    if (localExists && localContent.trim()) {
      await savePortalsYamlToMysql(username, localContent);
      return { source: "local-seeded", updatedLocal: false };
    }
    return { source: "local-only", updatedLocal: false };
  } catch (err) {
    await recordErrorLog({
      username: normalizeOwner(username),
      ip: "-",
      source: "portals-mysql-sync",
      method: "GET",
      path: "/api/portals",
      status: 500,
      error: err,
    }).catch(() => {});
    return { source: "local-only", updatedLocal: false };
  }
}

/**
 * Persist portals.yml to both MySQL (source of truth) and local disk (write-through).
 * Automatically upserts structured extraction rows into co_portal_extractions.
 */
export async function persistPortalsYaml(
  username: string,
  localFile: string,
  yamlText: string,
): Promise<{ mysqlSaved: boolean; extractionsSynced: number }> {
  atomicWriteWithBackup(localFile, yamlText);
  if (!isMysqlEnabled()) {
    return { mysqlSaved: false, extractionsSynced: 0 };
  }
  try {
    const res = await savePortalsYamlToMysql(username, yamlText);
    return { mysqlSaved: res.saved, extractionsSynced: res.extractionsSynced };
  } catch (err) {
    await recordErrorLog({
      username: normalizeOwner(username),
      ip: "-",
      source: "portals-mysql-save",
      method: "POST",
      path: "/api/portals",
      status: 500,
      error: err,
    }).catch(() => {});
    throw err;
  }
}
