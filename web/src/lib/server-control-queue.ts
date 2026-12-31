import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { RowDataPacket } from "mysql2/promise";
import { recordErrorLog } from "@/lib/error-logger";
import { getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";

export const ALLOWED_SERVER_COMMANDS = [
  "tunnel.start",
  "tunnel.stop",
  "tunnel.restart",
  "dns.switch_active",
  "dns.failover_vps1",
  "dns.failover_vps2",
  "service.restart_web",
  "service.start",
  "service.stop",
  "service.restart",
  "worker.start",
  "worker.stop",
  "worker.restart",
  "scheduler.pause_all",
  "scheduler.resume_all",
  "scheduler.disable_job",
  "scheduler.enable_job",
  "scheduler.run_now",
  "sync.backup_now",
  "sync.restore_only_empty",
  "replication.catch_up",
  "replication.full_sync",
  "storage.clone_empty",
  "redis.clone_empty",
  "node.bootstrap",
  "node.deploy",
  "node.rollback",
  "node.clone_repo",
] as const;

export type ServerCommandAction = (typeof ALLOWED_SERVER_COMMANDS)[number];

export interface ServerControlCommand {
  id: string;
  action: ServerCommandAction;
  targetNodeId: string;
  params: Record<string, string | number | boolean>;
  status: "pending" | "running" | "succeeded" | "failed";
  requestedBy: string;
  requestedAt: string;
  claimedBy?: string;
  startedAt?: string;
  completedAt?: string;
  result?: string;
}

interface CommandQueueFile {
  version: 1;
  updatedAt: string;
  commands: ServerControlCommand[];
}

const ALLOWED_SET = new Set<string>(ALLOWED_SERVER_COMMANDS);
const MAX_COMMANDS = 200;

function getDataRoot(): string {
  return process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
}

function getQueuePath(): string {
  return path.join(getDataRoot(), ".career-ops-web", "server-commands.json");
}

export function isAllowedServerCommand(action: string): action is ServerCommandAction {
  return ALLOWED_SET.has(action);
}

export function listServerCommands(): ServerControlCommand[] {
  const filePath = getQueuePath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<CommandQueueFile>;
    return Array.isArray(parsed.commands) ? parsed.commands.slice().reverse() : [];
  } catch {
    return [];
  }
}

export function enqueueServerCommand(input: {
  action: string;
  targetNodeId?: string;
  params?: Record<string, unknown>;
  requestedBy: string;
}): ServerControlCommand {
  if (!isAllowedServerCommand(input.action)) {
    throw new Error(`Command is not allowlisted: ${input.action}`);
  }
  const filePath = getQueuePath();
  let existing: ServerControlCommand[] = [];
  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<CommandQueueFile>;
      if (Array.isArray(parsed.commands)) existing = parsed.commands;
    } catch {
    }
  }
  const safeParams: Record<string, string | number | boolean> = {};
  if (input.params && typeof input.params === "object") {
    for (const [k, v] of Object.entries(input.params)) {
      if (!/^[a-zA-Z0-9_]{1,40}$/.test(k)) continue;
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        safeParams[k] = typeof v === "string" ? v.slice(0, 128) : v;
      }
    }
  }
  const command: ServerControlCommand = {
    id: `cmd_${crypto.randomBytes(6).toString("hex")}`,
    action: input.action,
    targetNodeId: String(input.targetNodeId || "vps-1").trim().slice(0, 64),
    params: safeParams,
    status: "pending",
    requestedBy: input.requestedBy,
    requestedAt: new Date().toISOString(),
  };
  existing.push(command);
  if (existing.length > MAX_COMMANDS) {
    existing = existing.slice(-MAX_COMMANDS);
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  const payload: CommandQueueFile = {
    version: 1,
    updatedAt: command.requestedAt,
    commands: existing,
  };
  fs.writeFileSync(tmpPath, `${JSON.stringify(payload, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
  return command;
}

const CREATE_COMMANDS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS co_server_commands (
  id VARCHAR(64) PRIMARY KEY,
  action VARCHAR(64) NOT NULL,
  target_node_id VARCHAR(64) NOT NULL,
  params_json TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'pending',
  requested_by VARCHAR(120) NOT NULL,
  requested_at DATETIME NOT NULL,
  claimed_by VARCHAR(64) NULL,
  started_at DATETIME NULL,
  completed_at DATETIME NULL,
  result TEXT NULL,
  INDEX idx_co_srv_cmd_status_target (status, target_node_id, requested_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
`.trim();

let tableEnsured = false;

async function ensureServerCommandsTable(): Promise<void> {
  if (tableEnsured) return;
  const pool = getMysqlPool();
  await pool.query(CREATE_COMMANDS_TABLE_SQL);
  tableEnsured = true;
}

function rowToCommand(row: RowDataPacket): ServerControlCommand {
  let params: Record<string, string | number | boolean> = {};
  if (typeof row.params_json === "string" && row.params_json.trim()) {
    try {
      const parsed = JSON.parse(row.params_json) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
          params[k] = v;
        }
      }
    } catch {
    }
  }
  const toIso = (val: unknown): string | undefined => {
    if (!val) return undefined;
    if (val instanceof Date) return val.toISOString();
    const s = String(val).trim();
    return s || undefined;
  };
  const statusRaw = String(row.status || "pending");
  const status: ServerControlCommand["status"] =
    statusRaw === "running" || statusRaw === "succeeded" || statusRaw === "failed" ? statusRaw : "pending";
  return {
    id: String(row.id || ""),
    action: String(row.action || "worker.restart") as ServerCommandAction,
    targetNodeId: String(row.target_node_id || "vps-1"),
    params,
    status,
    requestedBy: String(row.requested_by || "system"),
    requestedAt: toIso(row.requested_at) || new Date().toISOString(),
    ...(row.claimed_by ? { claimedBy: String(row.claimed_by) } : {}),
    ...(toIso(row.started_at) ? { startedAt: toIso(row.started_at) } : {}),
    ...(toIso(row.completed_at) ? { completedAt: toIso(row.completed_at) } : {}),
    ...(row.result != null ? { result: String(row.result) } : {}),
  };
}

export async function listServerCommandsAsync(): Promise<ServerControlCommand[]> {
  if (isMysqlEnabled()) {
    try {
      await ensureServerCommandsTable();
      await cleanupStaleRunningCommandsAsync(20);
      const pool = getMysqlPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        "SELECT id, action, target_node_id, params_json, status, requested_by, requested_at, claimed_by, started_at, completed_at, result FROM co_server_commands ORDER BY requested_at DESC LIMIT 200",
      );
      if (Array.isArray(rows)) {
        return rows.map(rowToCommand);
      }
    } catch (err) {
      void recordErrorLog({
        source: "server-control-queue",
        username: "system",
        error: err,
        context: { operation: "list_mysql_commands" },
      });
    }
  }
  return listServerCommands();
}

export async function enqueueServerCommandAsync(input: {
  action: string;
  targetNodeId?: string;
  params?: Record<string, unknown>;
  requestedBy: string;
}): Promise<ServerControlCommand> {
  const command = enqueueServerCommand(input);
  if (isMysqlEnabled()) {
    try {
      await ensureServerCommandsTable();
      const pool = getMysqlPool();
      await pool.query(
        "INSERT INTO co_server_commands (id, action, target_node_id, params_json, status, requested_by, requested_at) VALUES (?, ?, ?, ?, 'pending', ?, UTC_TIMESTAMP())",
        [
          command.id,
          command.action,
          command.targetNodeId,
          JSON.stringify(command.params || {}),
          command.requestedBy.slice(0, 120),
        ],
      );
    } catch (err) {
      void recordErrorLog({
        source: "server-control-queue",
        username: input.requestedBy,
        error: err,
        context: { operation: "enqueue_mysql_command", commandId: command.id, action: command.action },
      });
    }
  }
  return command;
}

export async function cancelPendingServerCommandAsync(commandId: string, cancelledBy: string, force = false): Promise<boolean> {
  const id = String(commandId || "").trim();
  if (!id) return false;
  let updated = false;
  if (isMysqlEnabled()) {
    try {
      const pool = getMysqlPool();
      const [res] = await pool.query(
        force
          ? "UPDATE co_server_commands SET status = 'failed', result = ?, completed_at = UTC_TIMESTAMP() WHERE id = ? AND status IN ('pending', 'running')"
          : "UPDATE co_server_commands SET status = 'failed', result = ?, completed_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'pending'",
        [`${force ? "Force cancelled" : "Cancelled"} by ${cancelledBy}`, id],
      );
      if (Number((res as { affectedRows?: number })?.affectedRows || 0) > 0) updated = true;
    } catch (err) {
      void recordErrorLog({
        source: "server-control-queue",
        username: cancelledBy,
        error: err,
        context: { operation: "cancel_mysql_command", commandId: id },
      });
    }
  }
  const fp = getQueuePath();
  if (fs.existsSync(fp)) {
    try {
      const raw = JSON.parse(fs.readFileSync(fp, "utf8")) as CommandQueueFile;
      if (Array.isArray(raw.commands)) {
        const target = raw.commands.find((c) => c.id === id && (c.status === "pending" || (force && c.status === "running")));
        if (target) {
          target.status = "failed";
          target.result = `Cancelled by ${cancelledBy}`;
          target.completedAt = new Date().toISOString();
          fs.writeFileSync(fp, JSON.stringify(raw, null, 2), { encoding: "utf8", mode: 0o600 });
          updated = true;
        }
      }
    } catch {
    }
  }
  return updated;
}

export async function updateServerCommandProgressAsync(input: {
  id: string;
  status: "pending" | "running" | "succeeded" | "failed";
  result?: string;
  claimedBy?: string;
  startedAt?: string;
  completedAt?: string;
}): Promise<void> {
  const id = String(input.id || "").trim();
  if (!id) return;
  const safeResult = typeof input.result === "string" ? input.result.slice(0, 4000) : undefined;
  const safeClaimedBy = typeof input.claimedBy === "string" ? input.claimedBy.slice(0, 120) : undefined;
  if (isMysqlEnabled()) {
    try {
      await ensureServerCommandsTable();
      const pool = getMysqlPool();
      const fields: string[] = ["status = ?"];
      const params: Array<string | null> = [input.status];
      if (safeResult !== undefined) {
        fields.push("result = ?");
        params.push(safeResult);
      }
      if (safeClaimedBy !== undefined) {
        fields.push("claimed_by = ?");
        params.push(safeClaimedBy);
      }
      if (input.status === "running") {
        fields.push("started_at = COALESCE(started_at, UTC_TIMESTAMP())");
      }
      if (input.status === "succeeded" || input.status === "failed") {
        fields.push("completed_at = UTC_TIMESTAMP()");
      }
      params.push(id);
      await pool.query(`UPDATE co_server_commands SET ${fields.join(", ")} WHERE id = ?`, params);
    } catch (err) {
      void recordErrorLog({
        source: "server-control-queue",
        error: err,
        context: { operation: "update_mysql_command_progress", commandId: id, status: input.status },
      });
    }
  }
  const fp = getQueuePath();
  if (fs.existsSync(fp)) {
    try {
      const raw = JSON.parse(fs.readFileSync(fp, "utf8")) as CommandQueueFile;
      if (Array.isArray(raw.commands)) {
        const target = raw.commands.find((c) => c.id === id);
        if (target) {
          target.status = input.status;
          if (safeResult !== undefined) target.result = safeResult;
          if (safeClaimedBy !== undefined) target.claimedBy = safeClaimedBy;
          if (input.startedAt) target.startedAt = input.startedAt;
          if (input.completedAt) target.completedAt = input.completedAt;
          raw.updatedAt = new Date().toISOString();
          const tmpPath = `${fp}.tmp.${process.pid}.${Date.now()}`;
          fs.writeFileSync(tmpPath, `${JSON.stringify(raw, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
          fs.renameSync(tmpPath, fp);
        }
      }
    } catch {
    }
  }
}

export async function cleanupStaleRunningCommandsAsync(maxAgeMinutes = 20): Promise<number> {
  const safeMin = Math.max(5, Math.min(240, Math.floor(Number(maxAgeMinutes) || 20)));
  const staleMsg = `Marked failed: stale running command (exceeded ${safeMin}m, process may have restarted)`;
  let cleaned = 0;
  if (isMysqlEnabled()) {
    try {
      const pool = getMysqlPool();
      const [res] = await pool.query(
        "UPDATE co_server_commands SET status = 'failed', result = CONCAT(COALESCE(result, ''), IF(COALESCE(result, '') = '', '', ' | '), ?), completed_at = UTC_TIMESTAMP() WHERE status = 'running' AND COALESCE(started_at, requested_at) < DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? MINUTE)",
        [staleMsg, safeMin],
      );
      cleaned += Number((res as { affectedRows?: number })?.affectedRows || 0);
    } catch (err) {
      void recordErrorLog({
        source: "server-control-queue",
        username: "system",
        error: err,
        context: { operation: "cleanup_stale_running_commands", maxAgeMinutes: safeMin },
      });
    }
  }
  const fp = getQueuePath();
  if (fs.existsSync(fp)) {
    try {
      const raw = JSON.parse(fs.readFileSync(fp, "utf8")) as CommandQueueFile;
      if (Array.isArray(raw.commands)) {
        const cutoffMs = Date.now() - safeMin * 60_000;
        let touched = false;
        for (const c of raw.commands) {
          if (c.status !== "running") continue;
          const refMs = Date.parse(c.startedAt || c.requestedAt || "");
          if (Number.isFinite(refMs) && refMs < cutoffMs) {
            c.status = "failed";
            c.result = c.result ? `${c.result} | ${staleMsg}` : staleMsg;
            c.completedAt = new Date().toISOString();
            touched = true;
            cleaned += 1;
          }
        }
        if (touched) {
          raw.updatedAt = new Date().toISOString();
          const tmpPath = `${fp}.tmp.${process.pid}.${Date.now()}`;
          fs.writeFileSync(tmpPath, `${JSON.stringify(raw, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
          fs.renameSync(tmpPath, fp);
        }
      }
    } catch {
      // Ignore local queue parse/write error.
    }
  }
  return cleaned;
}
