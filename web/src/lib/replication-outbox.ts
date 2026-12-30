import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DbEngine } from "@/lib/server-control-store";

export type ReplicationOp = "upsert" | "delete";

export interface ReplicationOutboxEvent {
  id: string;
  table: string;
  op: ReplicationOp;
  pk: string;
  syncVersion: number;
  updatedAt: string;
  tombstone: boolean;
  status: "pending" | "applied" | "failed";
  attempts: number;
  lastError?: string;
}

export interface ReplicationOutboxState {
  version: 1;
  updatedAt: string;
  events: ReplicationOutboxEvent[];
}

export interface SqlDialect {
  engine: DbEngine;
  quoteIdent(ident: string): string;
  placeholder(indexOneBased: number): string;
  buildUpsertSql(table: string, columns: string[], conflictCols: string[]): string;
}

const SAFE_IDENT_RE = /^[a-zA-Z0-9_]+$/;
const MAX_OUTBOX_EVENTS = 2000;

function getDataRoot(): string {
  return process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
}

function getOutboxPath(): string {
  return path.join(getDataRoot(), ".career-ops-web", "replication-outbox.json");
}

export function createSqlDialect(engine: DbEngine): SqlDialect {
  if (engine === "postgresql") {
    return {
      engine: "postgresql",
      quoteIdent: (ident: string) => {
        if (!SAFE_IDENT_RE.test(ident)) throw new Error(`Invalid SQL identifier: ${ident}`);
        return `"${ident}"`;
      },
      placeholder: (indexOneBased: number) => `$${indexOneBased}`,
      buildUpsertSql: (table: string, columns: string[], conflictCols: string[]) => {
        const q = (id: string) => {
          if (!SAFE_IDENT_RE.test(id)) throw new Error(`Invalid SQL identifier: ${id}`);
          return `"${id}"`;
        };
        const colSql = columns.map(q).join(", ");
        const valSql = columns.map((_, idx) => `$${idx + 1}`).join(", ");
        const conflictSql = conflictCols.map(q).join(", ");
        const updates = columns
          .filter((c) => !conflictCols.includes(c))
          .map((c) => `${q(c)} = EXCLUDED.${q(c)}`)
          .join(", ");
        return updates
          ? `INSERT INTO ${q(table)} (${colSql}) VALUES (${valSql}) ON CONFLICT (${conflictSql}) DO UPDATE SET ${updates}`
          : `INSERT INTO ${q(table)} (${colSql}) VALUES (${valSql}) ON CONFLICT (${conflictSql}) DO NOTHING`;
      },
    };
  }
  return {
    engine: "mysql",
    quoteIdent: (ident: string) => {
      if (!SAFE_IDENT_RE.test(ident)) throw new Error(`Invalid SQL identifier: ${ident}`);
      return `\`${ident}\``;
    },
    placeholder: () => "?",
    buildUpsertSql: (table: string, columns: string[], _conflictCols: string[]) => {
      const q = (id: string) => {
        if (!SAFE_IDENT_RE.test(id)) throw new Error(`Invalid SQL identifier: ${id}`);
        return `\`${id}\``;
      };
      const colSql = columns.map(q).join(", ");
      const valSql = columns.map(() => "?").join(", ");
      const updates = columns.map((c) => `${q(c)} = VALUES(${q(c)})`).join(", ");
      return `INSERT INTO ${q(table)} (${colSql}) VALUES (${valSql}) ON DUPLICATE KEY UPDATE ${updates}`;
    },
  };
}

export function readReplicationOutbox(): ReplicationOutboxState {
  const filePath = getOutboxPath();
  if (!fs.existsSync(filePath)) {
    return { version: 1, updatedAt: new Date().toISOString(), events: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<ReplicationOutboxState>;
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
      events: Array.isArray(parsed.events) ? parsed.events : [],
    };
  } catch {
    return { version: 1, updatedAt: new Date().toISOString(), events: [] };
  }
}

function writeReplicationOutboxAtomic(state: ReplicationOutboxState): void {
  const filePath = getOutboxPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(state)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function enqueueReplicationEvent(input: {
  table: string;
  op: ReplicationOp;
  pk: string;
}): ReplicationOutboxEvent {
  const state = readReplicationOutbox();
  const now = Date.now();
  const event: ReplicationOutboxEvent = {
    id: `rep_${crypto.randomBytes(6).toString("hex")}`,
    table: input.table,
    op: input.op,
    pk: input.pk,
    syncVersion: now,
    updatedAt: new Date(now).toISOString(),
    tombstone: input.op === "delete",
    status: "pending",
    attempts: 0,
  };
  state.events.push(event);
  if (state.events.length > MAX_OUTBOX_EVENTS) {
    state.events = state.events.slice(-MAX_OUTBOX_EVENTS);
  }
  state.updatedAt = event.updatedAt;
  writeReplicationOutboxAtomic(state);
  return event;
}

export function getReplicationLagSummary(): {
  total: number;
  pending: number;
  applied: number;
  failed: number;
  oldestPendingAgeSec: number | null;
} {
  const state = readReplicationOutbox();
  let pending = 0;
  let applied = 0;
  let failed = 0;
  let oldestPendingMs: number | null = null;
  for (const ev of state.events) {
    if (ev.status === "pending") {
      pending += 1;
      const ts = Date.parse(ev.updatedAt);
      if (Number.isFinite(ts) && (oldestPendingMs === null || ts < oldestPendingMs)) {
        oldestPendingMs = ts;
      }
    } else if (ev.status === "applied") {
      applied += 1;
    } else {
      failed += 1;
    }
  }
  return {
    total: state.events.length,
    pending,
    applied,
    failed,
    oldestPendingAgeSec: oldestPendingMs === null ? null : Math.max(0, Math.round((Date.now() - oldestPendingMs) / 1000)),
  };
}


const CREATE_OUTBOX_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS co_replication_outbox (
  id VARCHAR(64) PRIMARY KEY,
  table_name VARCHAR(128) NOT NULL,
  op VARCHAR(16) NOT NULL,
  pk VARCHAR(255) NOT NULL,
  sync_version BIGINT NOT NULL,
  updated_at DATETIME NOT NULL,
  tombstone TINYINT(1) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  attempts INT NOT NULL DEFAULT 0,
  last_error TEXT NULL,
  INDEX idx_co_rep_status (status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
`.trim();

let outboxTableEnsured = false;

async function ensureMysqlOutboxTable(): Promise<void> {
  if (outboxTableEnsured) return;
  const { getMysqlPool } = await import("@/lib/mysql-db");
  const pool = getMysqlPool();
  await pool.query(CREATE_OUTBOX_TABLE_SQL);
  outboxTableEnsured = true;
}

export async function enqueueReplicationEventAsync(input: {
  table: string;
  op: ReplicationOp;
  pk: string;
}): Promise<ReplicationOutboxEvent> {
  const local = enqueueReplicationEvent(input);
  try {
    const { isMysqlEnabled, getMysqlPool } = await import("@/lib/mysql-db");
    if (isMysqlEnabled()) {
      await ensureMysqlOutboxTable();
      const pool = getMysqlPool();
      await pool.query(
        "INSERT INTO co_replication_outbox (id, table_name, op, pk, sync_version, updated_at, tombstone, status, attempts) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?, 'pending', 0)",
        [local.id, local.table, local.op, local.pk.slice(0, 255), local.syncVersion, local.tombstone ? 1 : 0],
      );
    }
  } catch {
  }
  return local;
}

export async function listReplicationEventsAsync(limit = 50): Promise<ReplicationOutboxEvent[]> {
  try {
    const { isMysqlEnabled, getMysqlPool } = await import("@/lib/mysql-db");
    if (isMysqlEnabled()) {
      await ensureMysqlOutboxTable();
      const pool = getMysqlPool();
      const [rows] = await pool.query(
        "SELECT id, table_name, op, pk, sync_version, DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%sZ') AS updated_iso, tombstone, status, attempts, last_error FROM co_replication_outbox ORDER BY sync_version DESC LIMIT ?",
        [Math.min(200, Math.max(1, limit))],
      );
      if (Array.isArray(rows) && rows.length > 0) {
        return rows.map((r) => {
          const rec = r as Record<string, unknown>;
          return {
            id: String(rec.id || ""),
            table: String(rec.table_name || ""),
            op: rec.op === "delete" ? "delete" : "upsert",
            pk: String(rec.pk || ""),
            syncVersion: Number(rec.sync_version || 0),
            updatedAt: String(rec.updated_iso || new Date().toISOString()),
            tombstone: Number(rec.tombstone || 0) === 1,
            status: (rec.status === "applied" || rec.status === "failed" ? rec.status : "pending") as "pending" | "applied" | "failed",
            attempts: Number(rec.attempts || 0),
            ...(rec.last_error ? { lastError: String(rec.last_error) } : {}),
          };
        });
      }
    }
  } catch {
  }
  return readReplicationOutbox().events.slice(-limit).reverse();
}

export async function getReplicationLagSummaryAsync(): Promise<{
  total: number;
  pending: number;
  applied: number;
  failed: number;
  oldestPendingAgeSec: number | null;
}> {
  const events = await listReplicationEventsAsync(200);
  if (events.length === 0) return getReplicationLagSummary();
  let pending = 0;
  let applied = 0;
  let failed = 0;
  let oldestPendingMs: number | null = null;
  for (const ev of events) {
    if (ev.status === "pending") {
      pending += 1;
      const ts = Date.parse(ev.updatedAt);
      if (Number.isFinite(ts) && (oldestPendingMs === null || ts < oldestPendingMs)) {
        oldestPendingMs = ts;
      }
    } else if (ev.status === "applied") {
      applied += 1;
    } else {
      failed += 1;
    }
  }
  return {
    total: events.length,
    pending,
    applied,
    failed,
    oldestPendingAgeSec: oldestPendingMs === null ? null : Math.max(0, Math.round((Date.now() - oldestPendingMs) / 1000)),
  };
}
