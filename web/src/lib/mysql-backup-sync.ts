import fs from "node:fs";
import path from "node:path";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { recordErrorLog } from "@/lib/error-logger";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import {
  downloadMysqlTableBackupFromU3,
  isU3Enabled,
  uploadMysqlTableBackupToU3,
} from "@/lib/u3-storage";

export type BackupGroup = "a" | "b";
export type BackupGroupFilter = "a" | "b" | "all";
export type RestoreSource = "u3" | "local";

export const GROUP_A_TABLES = [
  "co_users",
  "co_roles",
  "co_permissions",
  "co_api_tokens",
  "co_api_endpoint_settings",
  "co_user_ai_config",
  "co_user_env",
  "co_user_templates",
  "co_user_text_files",
  "co_prompt_guide_items",
  "co_portal_credentials",
  "co_portal_sessions",
  "co_portal_discovered_jobs",
  "co_portal_extractions",
  "co_core_update_rules",
  "co_core_update_history",
] as const;

export const GROUP_B_TABLES = [
  "co_job_runs",
  "co_job_queue",
  "co_scheduler_heartbeat",
  "co_sessions",
  "co_meta",
  "co_ai_usage",
  "co_ai_usage_models",
  "co_user_provider_quota_cache",
  "co_error_logs",
  "co_traffic_logs",
] as const;

export type MysqlBackupTable = (typeof GROUP_A_TABLES)[number] | (typeof GROUP_B_TABLES)[number];

export interface MysqlBackupTableMeta {
  table: MysqlBackupTable;
  group: BackupGroup;
}

export interface MysqlBackupSnapshotFile {
  version: 1;
  table: MysqlBackupTable;
  group: BackupGroup;
  updatedAt: string;
  rowCount: number;
  rows: Array<Record<string, unknown>>;
}

export interface MysqlBackupTableStatus {
  table: MysqlBackupTable;
  group: BackupGroup;
  localExists: boolean;
  localRowCount: number | null;
  localUpdatedAt: string | null;
  mysqlRowCount: number | null;
  error?: string;
}

export interface MysqlBackupRunItem {
  table: MysqlBackupTable;
  group: BackupGroup;
  rowCount: number;
  localSaved: boolean;
  u3Uploaded: boolean;
  skipped?: string;
  error?: string;
}

export interface MysqlRestoreRunItem {
  table: MysqlBackupTable;
  group: BackupGroup;
  source: RestoreSource;
  sourceRowCount: number;
  restoredRowCount: number;
  skipped?: string;
  error?: string;
}

const TABLE_GROUP_MAP = new Map<string, BackupGroup>();
for (const table of GROUP_A_TABLES) TABLE_GROUP_MAP.set(table, "a");
for (const table of GROUP_B_TABLES) TABLE_GROUP_MAP.set(table, "b");

const SAFE_TABLE_RE = /^co_[a-z0-9_]+$/;
const SAFE_COL_RE = /^[a-zA-Z0-9_]+$/;
const RESTORE_BATCH_SIZE = 100;

function getDataRoot(): string {
  return process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
}

export function getLocalBackupFilePath(table: MysqlBackupTable, group: BackupGroup): string {
  return path.join(getDataRoot(), ".career-ops-web", "mysql-backups", group, `${table}.json`);
}

export function resolveMysqlBackupTables(
  group: BackupGroupFilter = "all",
  requestedTables?: string[],
): MysqlBackupTableMeta[] {
  if (Array.isArray(requestedTables) && requestedTables.length > 0) {
    const resolved: MysqlBackupTableMeta[] = [];
    const seen = new Set<string>();
    for (const raw of requestedTables) {
      const name = String(raw || "").trim();
      if (!SAFE_TABLE_RE.test(name) || seen.has(name)) continue;
      const mappedGroup = TABLE_GROUP_MAP.get(name);
      if (!mappedGroup) {
        throw new Error(`Unsupported backup table: ${name}`);
      }
      if (group !== "all" && mappedGroup !== group) continue;
      seen.add(name);
      resolved.push({ table: name as MysqlBackupTable, group: mappedGroup });
    }
    return resolved;
  }

  const out: MysqlBackupTableMeta[] = [];
  if (group === "a" || group === "all") {
    for (const table of GROUP_A_TABLES) out.push({ table, group: "a" });
  }
  if (group === "b" || group === "all") {
    for (const table of GROUP_B_TABLES) out.push({ table, group: "b" });
  }
  return out;
}

function readLocalSnapshot(table: MysqlBackupTable, group: BackupGroup): MysqlBackupSnapshotFile | null {
  const filePath = getLocalBackupFilePath(table, group);
  if (!fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<MysqlBackupSnapshotFile>;
    if (!parsed || !Array.isArray(parsed.rows)) return null;
    return {
      version: 1,
      table,
      group,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      rowCount: parsed.rows.length,
      rows: parsed.rows as Array<Record<string, unknown>>,
    };
  } catch {
    return null;
  }
}

function writeLocalSnapshotAtomic(snapshot: MysqlBackupSnapshotFile): void {
  const filePath = getLocalBackupFilePath(snapshot.table, snapshot.group);
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(snapshot)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

async function tableExistsInMysql(table: MysqlBackupTable): Promise<boolean> {
  const pool = getMysqlPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT 1 AS ok FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1",
    [table],
  );
  return rows.length > 0;
}

async function getMysqlTableColumns(table: MysqlBackupTable): Promise<string[]> {
  const pool = getMysqlPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COLUMN_NAME AS col FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
    [table],
  );
  return rows
    .map((row) => String(row.col || ""))
    .filter((col) => SAFE_COL_RE.test(col));
}

function serializeMysqlValue(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 19).replace("T", " ");
  }
  if (Buffer.isBuffer(value)) {
    return { __type: "buffer", base64: value.toString("base64") };
  }
  return value;
}

function deserializeMysqlValue(value: unknown): unknown {
  if (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (value as { __type?: unknown }).__type === "buffer" &&
    typeof (value as { base64?: unknown }).base64 === "string"
  ) {
    return Buffer.from((value as { base64: string }).base64, "base64");
  }
  if (value !== null && typeof value === "object") {
    return JSON.stringify(value);
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)) {
    return value.slice(0, 19).replace("T", " ");
  }
  return value;
}

export async function getMysqlBackupStatus(options?: {
  group?: BackupGroupFilter;
  tables?: string[];
}): Promise<{
  mysqlEnabled: boolean;
  u3Enabled: boolean;
  tables: MysqlBackupTableStatus[];
}> {
  const targets = resolveMysqlBackupTables(options?.group || "all", options?.tables);
  const mysqlEnabled = isMysqlEnabled();
  const u3Enabled = isU3Enabled();
  if (mysqlEnabled) {
    await ensureMysqlSchema();
  }
  const pool = mysqlEnabled ? getMysqlPool() : null;
  const statuses: MysqlBackupTableStatus[] = [];

  for (const target of targets) {
    const local = readLocalSnapshot(target.table, target.group);
    let mysqlRowCount: number | null = null;
    let errorMessage: string | undefined;
    if (pool) {
      try {
        const exists = await tableExistsInMysql(target.table);
        if (exists) {
          const [rows] = await pool.query<RowDataPacket[]>(
            `SELECT COUNT(*) AS cnt FROM \`${target.table}\``,
          );
          mysqlRowCount = Number(rows[0]?.cnt || 0);
        } else {
          mysqlRowCount = 0;
        }
      } catch (err) {
        errorMessage = err instanceof Error ? err.message : String(err);
      }
    }
    statuses.push({
      table: target.table,
      group: target.group,
      localExists: Boolean(local),
      localRowCount: local ? local.rowCount : null,
      localUpdatedAt: local?.updatedAt || null,
      mysqlRowCount,
      ...(errorMessage ? { error: errorMessage } : {}),
    });
  }

  return { mysqlEnabled, u3Enabled, tables: statuses };
}

export async function backupMysqlTablesToLocalAndU3(options?: {
  group?: BackupGroupFilter;
  tables?: string[];
  uploadToU3?: boolean;
  dryRun?: boolean;
}): Promise<{
  mysqlEnabled: boolean;
  u3Enabled: boolean;
  items: MysqlBackupRunItem[];
}> {
  const targets = resolveMysqlBackupTables(options?.group || "all", options?.tables);
  const mysqlEnabled = isMysqlEnabled();
  const u3Enabled = isU3Enabled();
  const shouldUploadU3 = options?.uploadToU3 !== false && u3Enabled;
  const dryRun = options?.dryRun === true;

  if (!mysqlEnabled) {
    throw new Error("MySQL is not enabled.");
  }
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const items: MysqlBackupRunItem[] = [];

  for (const target of targets) {
    try {
      const exists = await tableExistsInMysql(target.table);
      if (!exists) {
        items.push({
          table: target.table,
          group: target.group,
          rowCount: 0,
          localSaved: false,
          u3Uploaded: false,
          skipped: "table_not_found",
        });
        continue;
      }

      const [rows] = await pool.query<RowDataPacket[]>(`SELECT * FROM \`${target.table}\``);
      const serializedRows = rows.map((row) => {
        const out: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(row)) {
          out[key] = serializeMysqlValue(value);
        }
        return out;
      });

      const snapshot: MysqlBackupSnapshotFile = {
        version: 1,
        table: target.table,
        group: target.group,
        updatedAt: new Date().toISOString(),
        rowCount: serializedRows.length,
        rows: serializedRows,
      };

      let localSaved = false;
      let u3Uploaded = false;
      if (!dryRun) {
        writeLocalSnapshotAtomic(snapshot);
        localSaved = true;
        if (shouldUploadU3) {
          u3Uploaded = await uploadMysqlTableBackupToU3(
            target.table,
            target.group,
            `${JSON.stringify(snapshot)}\n`,
          );
        }
      }

      items.push({
        table: target.table,
        group: target.group,
        rowCount: serializedRows.length,
        localSaved,
        u3Uploaded,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      void recordErrorLog({
        source: "mysql-backup-sync",
        username: "system",
        error: err,
        context: { operation: "backup_table", table: target.table, group: target.group },
      });
      items.push({
        table: target.table,
        group: target.group,
        rowCount: 0,
        localSaved: false,
        u3Uploaded: false,
        error: message,
      });
    }
  }

  return { mysqlEnabled, u3Enabled, items };
}

export async function restoreMysqlTablesToMysql(options: {
  source: RestoreSource;
  group?: BackupGroupFilter;
  tables?: string[];
  overwrite?: boolean;
  onlyEmpty?: boolean;
  dryRun?: boolean;
}): Promise<{
  mysqlEnabled: boolean;
  u3Enabled: boolean;
  items: MysqlRestoreRunItem[];
}> {
  const targets = resolveMysqlBackupTables(options.group || "all", options.tables);
  const mysqlEnabled = isMysqlEnabled();
  const u3Enabled = isU3Enabled();
  const overwrite = options.overwrite === true;
  const onlyEmpty = options.onlyEmpty === true;
  const dryRun = options.dryRun === true;

  if (!mysqlEnabled) {
    throw new Error("MySQL is not enabled.");
  }
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const items: MysqlRestoreRunItem[] = [];

  for (const target of targets) {
    try {
      let snapshot: MysqlBackupSnapshotFile | null = null;
      if (options.source === "u3") {
        if (!u3Enabled) {
          items.push({
            table: target.table,
            group: target.group,
            source: options.source,
            sourceRowCount: 0,
            restoredRowCount: 0,
            skipped: "u3_disabled",
          });
          continue;
        }
        const raw = await downloadMysqlTableBackupFromU3(target.table, target.group);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<MysqlBackupSnapshotFile>;
          if (Array.isArray(parsed.rows)) {
            snapshot = {
              version: 1,
              table: target.table,
              group: target.group,
              updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
              rowCount: parsed.rows.length,
              rows: parsed.rows as Array<Record<string, unknown>>,
            };
          }
        }
      } else {
        snapshot = readLocalSnapshot(target.table, target.group);
      }

      if (!snapshot || snapshot.rows.length === 0) {
        items.push({
          table: target.table,
          group: target.group,
          source: options.source,
          sourceRowCount: 0,
          restoredRowCount: 0,
          skipped: "snapshot_missing_or_empty",
        });
        continue;
      }

      const exists = await tableExistsInMysql(target.table);
      if (!exists) {
        items.push({
          table: target.table,
          group: target.group,
          source: options.source,
          sourceRowCount: snapshot.rows.length,
          restoredRowCount: 0,
          skipped: "table_not_found",
        });
        continue;
      }

      if (onlyEmpty) {
        const [countRows] = await pool.query<RowDataPacket[]>(
          `SELECT COUNT(*) AS cnt FROM \`${target.table}\``,
        );
        if (Number(countRows[0]?.cnt || 0) > 0) {
          items.push({
            table: target.table,
            group: target.group,
            source: options.source,
            sourceRowCount: snapshot.rows.length,
            restoredRowCount: 0,
            skipped: "mysql_not_empty",
          });
          continue;
        }
      }

      const tableCols = await getMysqlTableColumns(target.table);
      const colSet = new Set(tableCols);
      const rowKeys = new Set<string>();
      for (const row of snapshot.rows) {
        if (!row || typeof row !== "object") continue;
        for (const key of Object.keys(row)) {
          if (colSet.has(key) && SAFE_COL_RE.test(key)) rowKeys.add(key);
        }
      }
      const columns = Array.from(rowKeys);
      if (columns.length === 0) {
        items.push({
          table: target.table,
          group: target.group,
          source: options.source,
          sourceRowCount: snapshot.rows.length,
          restoredRowCount: 0,
          skipped: "no_matching_columns",
        });
        continue;
      }

      if (dryRun) {
        items.push({
          table: target.table,
          group: target.group,
          source: options.source,
          sourceRowCount: snapshot.rows.length,
          restoredRowCount: snapshot.rows.length,
        });
        continue;
      }

      const colList = columns.map((col) => `\`${col}\``).join(", ");
      const rowPlaceholders = `(${columns.map(() => "?").join(", ")})`;
      const updateClause = overwrite
        ? ` ON DUPLICATE KEY UPDATE ${columns.map((col) => `\`${col}\` = VALUES(\`${col}\`)`).join(", ")}`
        : "";
      const prefix = overwrite ? "INSERT INTO" : "INSERT IGNORE INTO";

      let restoredRowCount = 0;
      for (let i = 0; i < snapshot.rows.length; i += RESTORE_BATCH_SIZE) {
        const batch = snapshot.rows.slice(i, i + RESTORE_BATCH_SIZE);
        const values: unknown[] = [];
        const groups: string[] = [];
        for (const row of batch) {
          if (!row || typeof row !== "object") continue;
          groups.push(rowPlaceholders);
          for (const col of columns) {
            values.push(col in row ? deserializeMysqlValue(row[col]) : null);
          }
        }
        if (groups.length === 0) continue;
        const sql = `${prefix} \`${target.table}\` (${colList}) VALUES ${groups.join(", ")}${updateClause}`;
        const [result] = await pool.query<ResultSetHeader>(sql, values);
        restoredRowCount += Number(result.affectedRows || 0);
      }

      items.push({
        table: target.table,
        group: target.group,
        source: options.source,
        sourceRowCount: snapshot.rows.length,
        restoredRowCount,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      void recordErrorLog({
        source: "mysql-backup-sync",
        username: "system",
        error: err,
        context: { operation: "restore_table", table: target.table, group: target.group, source: options.source },
      });
      items.push({
        table: target.table,
        group: target.group,
        source: options.source,
        sourceRowCount: 0,
        restoredRowCount: 0,
        error: message,
      });
    }
  }

  return { mysqlEnabled, u3Enabled, items };
}
