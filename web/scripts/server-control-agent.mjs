#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveCodeRoot } from "../src/lib/core/code-root.mjs";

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
    case "replication.catch_up":
      return "replication outbox acknowledged";
    default:
      throw new Error(`Unsupported action: ${action}`);
  }
}

function main() {
  const once = process.argv.includes("--once");
  const nodeArg = process.argv.find((a) => a.startsWith("--node="));
  const nodeId = nodeArg ? nodeArg.slice("--node=".length).trim() : process.env.CAREER_OPS_NODE_ID || "vps-1";
  const root = resolveCodeRoot(process.cwd(), process.env);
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
      cmd.result = output || "ok";
    } catch (err) {
      cmd.status = "failed";
      cmd.completedAt = new Date().toISOString();
      cmd.result = err instanceof Error ? err.message.slice(0, 400) : String(err).slice(0, 400);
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

main();
