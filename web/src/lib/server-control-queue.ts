import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const ALLOWED_SERVER_COMMANDS = [
  "tunnel.start",
  "tunnel.stop",
  "tunnel.restart",
  "dns.failover_vps1",
  "dns.failover_vps2",
  "service.restart_web",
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
