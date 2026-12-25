import { createHash } from "node:crypto";
import fs from "node:fs";
import * as yaml from "js-yaml";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { recordErrorLog } from "@/lib/error-logger";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";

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
  }
  return rows.length;
}

export async function loadPortalsYamlFromMysql(username: string): Promise<PortalsMysqlRecord | null> {
  if (!isMysqlEnabled()) return null;
  const owner = normalizeOwner(username);
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    "SELECT yaml_content, content_hash, updated_at FROM co_user_portals_config WHERE owner_username = ? LIMIT 1",
    [owner],
  );
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const row = rows[0] as Record<string, unknown>;
  const yamlContent = String(row.yaml_content || "");
  if (!yamlContent.trim()) return null;
  return {
    yamlContent,
    contentHash: String(row.content_hash || computePortalsYamlHash(yamlContent)),
    updatedAt: Number(row.updated_at || 0),
  };
}

export async function savePortalsYamlToMysql(username: string, yamlText: string): Promise<{ saved: boolean; hash: string; extractionsSynced: number }> {
  const hash = computePortalsYamlHash(yamlText);
  if (!isMysqlEnabled()) return { saved: false, hash, extractionsSynced: 0 };
  const owner = normalizeOwner(username);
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
  const extractionsSynced = await syncPortalExtractionsToMysql(owner, yamlText);
  return { saved: true, hash, extractionsSynced };
}

/**
 * Keep local portals.yml synchronized with MySQL (single source of truth).
 * - Protects existing local extraction configs: if local has extraction entries
 *   and MySQL is empty or has none yet, promotes local to MySQL automatically.
 * - Otherwise if MySQL differs from local (or local is missing), writes MySQL
 *   content through to local disk and ensures co_portal_extractions is populated.
 */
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
      if (localExists && localExtCount > 0 && remoteExtCount === 0) {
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
