import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { getMysqlPool } from "@/lib/mysql-db";
import { readAlertsConfig, sendAlertNotification } from "@/lib/server-control-alerts";
import {
  deleteDbBackupFromU3,
  downloadDbBackupFromU3,
  isU3Enabled,
  uploadDbBackupToU3,
} from "@/lib/u3-storage";

export interface DbBackupManifest {
  id: string;
  createdAt: string;
  createdBy: string;
  storage: "local" | "u3";
  u3Key?: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  tableCount: number;
  totalRows: number;
  truncated: boolean;
  tables: Array<{ name: string; rows: number }>;
}

interface SnapshotPayload {
  version: number;
  createdAt: string;
  tables: Array<{ name: string; ddl: string; rows: Array<Record<string, unknown>> }>;
}

const BACKUP_BATCH_SIZE = 500;

function resolveDataRoot(): string {
  return process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
}

function getBackupsDir(): string {
  const dir = path.join(resolveDataRoot(), ".career-ops-web", "backups");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function getManifestsPath(): string {
  return path.join(resolveDataRoot(), ".career-ops-web", "server-control-backups.json");
}

export function listDbBackupManifests(): DbBackupManifest[] {
  const fp = getManifestsPath();
  if (!fs.existsSync(fp)) return [];
  try {
    const arr = JSON.parse(fs.readFileSync(fp, "utf8")) as DbBackupManifest[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

const MAX_BACKUP_RETENTION = 100;

function writeDbBackupManifests(items: DbBackupManifest[]): void {
  const kept = items.slice(0, MAX_BACKUP_RETENTION);
  const dropped = items.slice(MAX_BACKUP_RETENTION);
  for (const old of dropped) {
    try {
      const localPath = path.join(getBackupsDir(), path.basename(old.fileName));
      if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
    } catch {
    }
    if (old.u3Key) void deleteDbBackupFromU3(old.u3Key);
  }
  const fp = getManifestsPath();
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const tmp = `${fp}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(kept, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, fp);
}

export async function readDbBackupArchive(backupId: string): Promise<{ manifest: DbBackupManifest; buffer: Buffer }> {
  const manifest = listDbBackupManifests().find((m) => m.id === backupId);
  if (!manifest) throw new Error("Backup manifest not found.");
  const filePath = path.join(getBackupsDir(), path.basename(manifest.fileName));
  if (fs.existsSync(filePath)) {
    return { manifest, buffer: fs.readFileSync(filePath) };
  }
  if (manifest.u3Key) {
    const remote = await downloadDbBackupFromU3(manifest.u3Key);
    if (remote) return { manifest, buffer: remote };
  }
  throw new Error("Backup archive file not found locally or in U3/S3.");
}

export async function createMysqlBackupSnapshot(createdBy: string): Promise<DbBackupManifest> {
  try {
    const pool = getMysqlPool();
    const [tableRows] = await pool.query("SHOW TABLES LIKE 'co_%'");
    const tableNames = (Array.isArray(tableRows) ? tableRows : [])
      .map((r) => String(Object.values(r as Record<string, unknown>)[0] || ""))
      .filter((t) => /^co_[a-z0-9_]+$/.test(t));

    const tables: SnapshotPayload["tables"] = [];
    let totalRows = 0;
    for (const table of tableNames) {
      const [createRows] = await pool.query(`SHOW CREATE TABLE \`${table}\``);
      const createRec = Array.isArray(createRows) && createRows[0] ? (createRows[0] as Record<string, unknown>) : {};
      const ddl = String(createRec["Create Table"] || "");
      const collected: Array<Record<string, unknown>> = [];
      let offset = 0;
      while (true) {
        const [batch] = await pool.query(`SELECT * FROM \`${table}\` LIMIT ? OFFSET ?`, [BACKUP_BATCH_SIZE, offset]);
        const list = Array.isArray(batch) ? (batch as Array<Record<string, unknown>>) : [];
        if (list.length === 0) break;
        for (const r of list) collected.push(r);
        if (list.length < BACKUP_BATCH_SIZE) break;
        offset += list.length;
      }
      totalRows += collected.length;
      tables.push({ name: table, ddl, rows: collected });
    }

    const createdAt = new Date().toISOString();
    const payload: SnapshotPayload = { version: 2, createdAt, tables };
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(payload), "utf8"), { level: 6 });
    const sha256 = crypto.createHash("sha256").update(gz).digest("hex");
    const stamp = createdAt.replace(/[:.]/g, "-");
    const fileName = `co-mysql-backup-${stamp}.json.gz`;
    fs.writeFileSync(path.join(getBackupsDir(), fileName), gz, { mode: 0o600 });

    let storage: "local" | "u3" = "local";
    let u3Key: string | undefined;
    if (isU3Enabled()) {
      const uploaded = await uploadDbBackupToU3(fileName, gz);
      if (uploaded) {
        storage = "u3";
        u3Key = uploaded.u3Key;
      }
    }

    const manifest: DbBackupManifest = {
      id: crypto.randomUUID(),
      createdAt,
      createdBy,
      storage,
      u3Key,
      fileName,
      sizeBytes: gz.length,
      sha256,
      tableCount: tables.length,
      totalRows,
      truncated: false,
      tables: tables.map((t) => ({ name: t.name, rows: t.rows.length })),
    };

    const existing = listDbBackupManifests();
    writeDbBackupManifests([manifest, ...existing]);
    return manifest;
  } catch (err) {
    if (readAlertsConfig().thresholds.notifyBackupFailed) void sendAlertNotification({
      severity: "critical",
      eventKey: "db_backup_failed",
      title: "MySQL Backup Snapshot Failed",
      message: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

export async function restoreMysqlBackupSnapshot(
  backupId: string,
  dryRun = true,
): Promise<{
  backupId: string;
  dryRun: boolean;
  checksumOk: boolean;
  tables: Array<{ name: string; plannedRows: number; insertedRows: number }>;
}> {
  const { manifest, buffer: gz } = await readDbBackupArchive(backupId);
  const actualSha = crypto.createHash("sha256").update(gz).digest("hex");
  const checksumOk = actualSha === manifest.sha256;
  if (!checksumOk) throw new Error("Backup checksum mismatch — aborting restore.");

  const payload = JSON.parse(zlib.gunzipSync(gz).toString("utf8")) as SnapshotPayload;
  const results: Array<{ name: string; plannedRows: number; insertedRows: number }> = [];

  if (dryRun) {
    for (const tbl of payload.tables || []) {
      if (!/^co_[a-z0-9_]+$/.test(tbl.name)) continue;
      results.push({ name: tbl.name, plannedRows: tbl.rows.length, insertedRows: 0 });
    }
    return { backupId, dryRun: true, checksumOk, tables: results };
  }

  const pool = getMysqlPool();
  const conn = await pool.getConnection();
  try {
    for (const tbl of payload.tables || []) {
      if (!/^co_[a-z0-9_]+$/.test(tbl.name)) continue;
      if (tbl.ddl) {
        await conn.query(tbl.ddl.replace(/^CREATE TABLE\s+/i, "CREATE TABLE IF NOT EXISTS "));
      }
      if (!Array.isArray(tbl.rows) || tbl.rows.length === 0) {
        results.push({ name: tbl.name, plannedRows: 0, insertedRows: 0 });
        continue;
      }
      const cols = Object.keys(tbl.rows[0]);
      const colList = cols.map((c) => `\`${c}\``).join(", ");
      const placeholders = cols.map(() => "?").join(", ");
      const insertSql = `INSERT IGNORE INTO \`${tbl.name}\` (${colList}) VALUES (${placeholders})`;
      let inserted = 0;
      await conn.beginTransaction();
      try {
        for (const row of tbl.rows) {
          const [res] = await conn.query(insertSql, cols.map((c) => row[c]));
          const affected = Number((res as { affectedRows?: number })?.affectedRows || 0);
          inserted += affected;
        }
        await conn.commit();
      } catch (tblErr) {
        await conn.rollback();
        throw tblErr;
      }
      results.push({ name: tbl.name, plannedRows: tbl.rows.length, insertedRows: inserted });
    }
    return { backupId, dryRun: false, checksumOk, tables: results };
  } finally {
    conn.release();
  }
}

export async function deleteDbBackupManifest(backupId: string): Promise<boolean> {
  const items = listDbBackupManifests();
  const found = items.find((m) => m.id === backupId);
  if (!found) return false;
  const fp = path.join(getBackupsDir(), path.basename(found.fileName));
  if (fs.existsSync(fp)) fs.unlinkSync(fp);
  if (found.u3Key) await deleteDbBackupFromU3(found.u3Key);
  writeDbBackupManifests(items.filter((m) => m.id !== backupId));
  return true;
}
