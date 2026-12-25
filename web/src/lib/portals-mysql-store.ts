import { createHash } from "node:crypto";
import fs from "node:fs";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { recordErrorLog } from "@/lib/error-logger";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";

export type PortalsMysqlRecord = {
  yamlContent: string;
  contentHash: string;
  updatedAt: number;
};

function normalizeOwner(username?: string | null): string {
  const clean = String(username || "default").trim().toLowerCase();
  return clean || "default";
}

export function computePortalsYamlHash(yamlText: string): string {
  return createHash("sha256").update(String(yamlText || ""), "utf8").digest("hex");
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

export async function savePortalsYamlToMysql(username: string, yamlText: string): Promise<{ saved: boolean; hash: string }> {
  const hash = computePortalsYamlHash(yamlText);
  if (!isMysqlEnabled()) return { saved: false, hash };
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
  return { saved: true, hash };
}

/**
 * Keep local portals.yml synchronized with MySQL (single source of truth).
 * - If MySQL has a record and local file is missing or has a different hash,
 *   writes MySQL content through to the local file.
 * - If MySQL has no record yet but local file exists, seeds MySQL once.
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

    if (remote) {
      if (!localExists || localHash !== remote.contentHash) {
        atomicWriteWithBackup(localFile, remote.yamlContent);
        return { source: "mysql", updatedLocal: true };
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
 * Always writes local file first so scanners keep working immediately, and logs
 * any MySQL sync failure explicitly to co_error_logs.
 */
export async function persistPortalsYaml(
  username: string,
  localFile: string,
  yamlText: string,
): Promise<{ mysqlSaved: boolean }> {
  atomicWriteWithBackup(localFile, yamlText);
  if (!isMysqlEnabled()) {
    return { mysqlSaved: false };
  }
  try {
    const res = await savePortalsYamlToMysql(username, yamlText);
    return { mysqlSaved: res.saved };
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
