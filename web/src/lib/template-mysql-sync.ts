import fs from "node:fs";
import path from "node:path";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";

export function userRootFromDataRoot(dataRoot: string): string {
  return path.basename(dataRoot) === "data" ? path.dirname(dataRoot) : dataRoot;
}

export function templateRelPath(dataRoot: string, absPath: string): string {
  return path.relative(userRootFromDataRoot(dataRoot), absPath).replace(/\\/g, "/").replace(/^\/+/, "");
}

export async function listTemplatesFromMysql(
  username: string,
  kind: "cv" | "cover",
): Promise<Array<{ name: string; rel_path: string; is_default: number; updated_at_ms: number }>> {
  if (!isMysqlEnabled()) return [];
  const target = username.trim().toLowerCase();
  if (!target) return [];
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    "SELECT name, rel_path, is_default, updated_at_ms FROM co_user_templates WHERE username = ? AND kind = ?",
    [target, kind],
  );
  return Array.isArray(rows) ? (rows as Array<{ name: string; rel_path: string; is_default: number; updated_at_ms: number }>) : [];
}

export async function syncTemplateMetadataToMysql(params: {
  username: string;
  kind: "cv" | "cover";
  name: string;
  absPath: string;
  dataRoot: string;
  isDefault?: boolean;
}): Promise<void> {
  if (!isMysqlEnabled()) return;
  const username = params.username.trim().toLowerCase();
  if (!username || !params.name) return;
  const relPath = templateRelPath(params.dataRoot, params.absPath);
  let sizeBytes = 0;
  try {
    sizeBytes = fs.statSync(params.absPath).size;
  } catch {
  }
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.execute(
    `INSERT INTO co_user_templates (username, kind, name, rel_path, is_default, size_bytes, updated_at_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       rel_path = VALUES(rel_path),
       is_default = IF(? IS NULL, is_default, VALUES(is_default)),
       size_bytes = VALUES(size_bytes),
       updated_at_ms = VALUES(updated_at_ms)`,
    [
      username,
      params.kind,
      params.name,
      relPath,
      params.isDefault ? 1 : 0,
      sizeBytes,
      Date.now(),
      params.isDefault === undefined ? null : 1,
    ],
  );
}

export async function deleteTemplateMetadataFromMysql(
  username: string,
  kind: "cv" | "cover",
  name: string,
): Promise<void> {
  if (!isMysqlEnabled()) return;
  const target = username.trim().toLowerCase();
  if (!target || !name) return;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.execute(
    "DELETE FROM co_user_templates WHERE username = ? AND kind = ? AND name = ?",
    [target, kind, name],
  );
}

export async function setDefaultTemplateInMysql(
  username: string,
  kind: "cv" | "cover",
  name: string,
): Promise<void> {
  if (!isMysqlEnabled()) return;
  const target = username.trim().toLowerCase();
  if (!target) return;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.execute(
    "UPDATE co_user_templates SET is_default = 0 WHERE username = ? AND kind = ?",
    [target, kind],
  );
  if (name) {
    await pool.execute(
      "UPDATE co_user_templates SET is_default = 1, updated_at_ms = ? WHERE username = ? AND kind = ? AND name = ?",
      [Date.now(), target, kind, name],
    );
  }
}
