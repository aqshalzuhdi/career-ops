#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED_ACTIONS = new Set([
  "tunnel.start",
  "tunnel.stop",
  "tunnel.restart",
  "dns.failover_vps1",
  "dns.failover_vps2",
  "service.restart_web",
  "sync.backup_now",
  "sync.restore_only_empty",
  "replication.catch_up",
]);

function executeAllowlistedAction(root, action, params) {
  const safeGroup = params?.group === "a" || params?.group === "b" ? params.group : "all";
  switch (action) {
    case "tunnel.start":
      execFileSync("/usr/local/bin/cf-watchdog.sh", [], { stdio: "pipe", timeout: 15000 });
      return "cf-watchdog executed";
    case "tunnel.stop":
      execFileSync("pkill", ["-9", "-x", "cloudflared"], { stdio: "pipe", timeout: 10000 });
      return "cloudflared stopped";
    case "tunnel.restart":
      try {
        execFileSync("pkill", ["-9", "-x", "cloudflared"], { stdio: "pipe", timeout: 10000 });
      } catch {
      }
      execFileSync("/usr/local/bin/cf-watchdog.sh", [], { stdio: "pipe", timeout: 15000 });
      return "cloudflared restarted";
    case "dns.failover_vps1":
      execFileSync(path.join(root, "scripts/deploy/co-dns-switch.sh"), ["vps1"], { stdio: "pipe", timeout: 20000 });
      return "DNS switched to vps1";
    case "dns.failover_vps2":
      execFileSync(path.join(root, "scripts/deploy/co-dns-switch.sh"), ["vps2"], { stdio: "pipe", timeout: 20000 });
      return "DNS switched to vps2";
    case "service.restart_web":
      execFileSync("pkill", ["-9", "-f", "[u]i-server.mjs"], { stdio: "pipe", timeout: 10000 });
      return "ui-server restart signal sent";
    case "sync.backup_now":
      return execFileSync(
        process.execPath,
        [path.join(root, "web/scripts/sync-mysql-backup.mjs"), "--direction=backup", `--group=${safeGroup}`],
        { encoding: "utf8", timeout: 120000 },
      ).trim().slice(-600);
    case "sync.restore_only_empty":
      return execFileSync(
        process.execPath,
        [
          path.join(root, "web/scripts/sync-mysql-backup.mjs"),
          "--direction=restore",
          "--source=u3",
          `--group=${safeGroup}`,
          "--only-empty",
        ],
        { encoding: "utf8", timeout: 120000 },
      ).trim().slice(-600);
    case "replication.catch_up": {
      const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || root;
      const outboxPath = path.join(dataRoot, ".career-ops-web", "replication-outbox.json");
      if (!fs.existsSync(outboxPath)) return "outbox empty";
      const outbox = JSON.parse(fs.readFileSync(outboxPath, "utf8"));
      const events = Array.isArray(outbox?.events) ? outbox.events : [];
      const pending = events.filter((ev) => ev && ev.status === "pending");
      if (pending.length === 0) return "0 pending events";
      const tables = Array.from(new Set(pending.map((ev) => String(ev.table || "").trim()).filter((t) => /^co_[a-z0-9_]+$/.test(t))));
      let output = "no valid tables";
      if (tables.length > 0) {
        output = execFileSync(
          process.execPath,
          [path.join(root, "web/scripts/sync-mysql-backup.mjs"), "--direction=backup", `--tables=${tables.join(",")}`],
          { encoding: "utf8", timeout: 120000 },
        ).trim().slice(-400);
      }
      for (const ev of pending) {
        ev.status = "applied";
        ev.attempts = Number(ev.attempts || 0) + 1;
      }
      const tmp = `${outboxPath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmp, `${JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), events }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      fs.renameSync(tmp, outboxPath);
      return `applied=${pending.length} tables=${tables.join(",") || "-"} ${output}`.slice(0, 500);
    }
    default:
      throw new Error(`Unsupported action: ${action}`);
  }
}

function redactAgentText(raw) {
  return String(raw || "")
    .replace(/(--token\s+)\S+/gi, "$1[REDACTED]")
    .replace(/(mysql|postgres(?:ql)?|redis):\/\/[^\s"']+/gi, "$1://[REDACTED]")
    .replace(/(password|secret|token|apikey)=[^&\s"']+/gi, "$1=[REDACTED]")
    .slice(0, 500);
}

function appendAgentAuditLog(dataRoot, entry) {
  try {
    const dir = path.join(dataRoot, ".career-ops-web");
    fs.mkdirSync(dir, { recursive: true });
    const logFile = path.join(dir, "server-control-agent.log");
    const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
    fs.appendFileSync(logFile, `${line}\n`, { encoding: "utf8", mode: 0o600 });
  } catch {
  }
}

async function sendAutomationErrorCallback(payload) {
  const url = String(process.env.CO_ERROR_CALLBACK_URL || "").trim();
  if (!url || (!url.startsWith("https://") && !url.startsWith("http://"))) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "server-control-agent",
        ts: new Date().toISOString(),
        ...payload,
      }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
  }
}

async function main() {
  const once = process.argv.includes("--once");
  const nodeArg = process.argv.find((a) => a.startsWith("--node="));
  const nodeId = nodeArg ? nodeArg.slice("--node=".length).trim() : process.env.CAREER_OPS_NODE_ID || "vps-1";
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const root = (process.env.CAREER_OPS_CODE_ROOT || "").trim() ? path.resolve(process.cwd(), process.env.CAREER_OPS_CODE_ROOT.trim()) : path.resolve(scriptDir, "../..");
  const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || root;
  const queuePath = path.join(dataRoot, ".career-ops-web", "server-commands.json");

  if (!fs.existsSync(queuePath)) {
    if (once) console.log("[server-control-agent] no pending commands");
    return;
  }

  const parsed = JSON.parse(fs.readFileSync(queuePath, "utf8"));
  const commands = Array.isArray(parsed?.commands) ? parsed.commands : [];
  let changed = false;

  for (const cmd of commands) {
    if (!cmd || cmd.status !== "pending") continue;
    if (cmd.targetNodeId && cmd.targetNodeId !== nodeId && cmd.targetNodeId !== "all") continue;
    if (!ALLOWED_ACTIONS.has(cmd.action)) continue;
    cmd.status = "running";
    try {
      const output = executeAllowlistedAction(root, cmd.action, cmd.params || {});
      cmd.status = "succeeded";
      cmd.completedAt = new Date().toISOString();
      cmd.result = redactAgentText(output || "ok");
      appendAgentAuditLog(dataRoot, {
        level: "info",
        category: "traffic",
        nodeId,
        commandId: cmd.id,
        action: cmd.action,
        status: "succeeded",
        detail: cmd.result,
      });
    } catch (err) {
      const msg = redactAgentText(err instanceof Error ? err.message : String(err));
      cmd.status = "failed";
      cmd.completedAt = new Date().toISOString();
      cmd.result = msg;
      appendAgentAuditLog(dataRoot, {
        level: "error",
        category: "error_trace",
        nodeId,
        commandId: cmd.id,
        action: cmd.action,
        status: "failed",
        detail: msg,
      });
      await sendAutomationErrorCallback({
        nodeId,
        commandId: cmd.id,
        action: cmd.action,
        error: msg,
      });
    }
    changed = true;
    console.log(`[server-control-agent] ${cmd.id} ${cmd.action} -> ${cmd.status}`);
  }

  if (changed) {
    const tmpPath = `${queuePath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(
      tmpPath,
      `${JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), commands }, null, 2)}\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    fs.renameSync(tmpPath, queuePath);
  }
}

void main();
