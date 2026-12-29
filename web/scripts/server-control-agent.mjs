#!/usr/bin/env node

import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function decryptVaultSecret(encoded) {
  if (!encoded || typeof encoded !== "string" || !encoded.startsWith("v1:")) return "";
  const rawKey = String(process.env.CAREER_OPS_VAULT_KEY || "").trim();
  if (!rawKey) return "";
  const parts = encoded.split(":");
  if (parts.length !== 4) return "";
  try {
    const key = crypto.createHash("sha256").update(rawKey, "utf8").digest();
    const iv = Buffer.from(parts[1], "base64");
    const tag = Buffer.from(parts[2], "base64");
    const ciphertext = Buffer.from(parts[3], "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

function buildAgentMysqlSslOptions(sslMode, caCertPemEnc) {
  if (sslMode === "disabled") return undefined;
  if (sslMode === "required") return { rejectUnauthorized: false };
  const caPem = caCertPemEnc ? decryptVaultSecret(caCertPemEnc).trim() : "";
  if (sslMode === "verify_ca") {
    return {
      rejectUnauthorized: true,
      ...(caPem ? { ca: caPem } : {}),
      checkServerIdentity: () => undefined,
    };
  }
  return {
    rejectUnauthorized: true,
    ...(caPem ? { ca: caPem } : {}),
  };
}

function loadEnvFileIfPresent(filePath) {
  if (!fs.existsSync(filePath)) return;
  try {
    for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
      if (k && !(k in process.env)) process.env[k] = v;
    }
  } catch {
  }
}

async function pullServerControlConfigFromU3(dataRoot) {
  const endpoint = (process.env.U3_ENDPOINT || process.env.S3_ENDPOINT || "https://u3.altare.global").trim();
  const region = (process.env.U3_REGION || process.env.S3_REGION || "auto").trim();
  const bucket = (process.env.U3_BUCKET || process.env.S3_BUCKET || "").trim();
  const accessKeyId = (process.env.U3_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (process.env.U3_SECRET_ACCESS_KEY || process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || "").trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return false;
  try {
    const { GetObjectCommand, S3Client } = await import("@aws-sdk/client-s3");
    const client = new S3Client({
      endpoint,
      region,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
    const res = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: "system/backups/server-control-config.json" }),
    );
    if (!res.Body) return false;
    const chunks = [];
    for await (const c of res.Body) chunks.push(Buffer.from(c));
    const parsedU3 = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!parsedU3 || typeof parsedU3 !== "object") return false;
    const localPath = path.join(dataRoot, ".career-ops-web", "server-control-config.json");
    let localTs = 0;
    if (fs.existsSync(localPath)) {
      try {
        const localObj = JSON.parse(fs.readFileSync(localPath, "utf8"));
        localTs = Date.parse(String(localObj?.updatedAt || "")) || 0;
      } catch {
      }
    }
    const u3Ts = Date.parse(String(parsedU3.updatedAt || "")) || 0;
    if (u3Ts <= localTs) return false;
    fs.mkdirSync(path.dirname(localPath), { recursive: true, mode: 0o700 });
    const tmp = `${localPath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, `${JSON.stringify(parsedU3, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, localPath);
    return true;
  } catch {
    return false;
  }
}

function resolveEnvMysqlOptions() {
  const rawUrl = (process.env.MYSQL_URL || process.env.CAREER_OPS_MYSQL_URL || "").trim();
  let host = process.env.MYSQL_HOST || "127.0.0.1";
  let port = Number(process.env.MYSQL_PORT || "3306");
  let user = process.env.MYSQL_USER || "career_ops";
  let password = process.env.MYSQL_PASSWORD || "";
  let database = process.env.MYSQL_DATABASE || "career_ops";
  let sslMode = (process.env.MYSQL_SSL || "").trim().toUpperCase();
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.hostname) host = parsed.hostname;
      if (parsed.port) port = Number(parsed.port);
      if (parsed.username) user = decodeURIComponent(parsed.username);
      if (parsed.password) password = decodeURIComponent(parsed.password);
      const dbPath = parsed.pathname.replace(/^\/+/, "");
      if (dbPath) database = dbPath;
      const qSsl = (parsed.searchParams.get("ssl-mode") || parsed.searchParams.get("sslMode") || "").trim().toUpperCase();
      if (qSsl) sslMode = qSsl;
    } catch {
    }
  }
  const caPath = (process.env.MYSQL_SSL_CA || "").trim();
  let ssl;
  if (caPath && fs.existsSync(caPath)) {
    ssl = { ca: fs.readFileSync(caPath, "utf8"), rejectUnauthorized: true };
  } else if (sslMode === "REQUIRED" || sslMode === "TRUE" || sslMode === "1") {
    ssl = { rejectUnauthorized: false };
  } else if (sslMode === "VERIFY_CA" || sslMode === "VERIFY_IDENTITY") {
    ssl = { rejectUnauthorized: true };
  }
  return { host, port, user, password, database, connectTimeout: 10000, ...(ssl ? { ssl } : {}) };
}

async function runMysqlAsyncReplication(root, dataRoot, tables) {
  loadEnvFileIfPresent(path.join(root, ".env.mysql"));
  loadEnvFileIfPresent(path.join(root, ".env.local"));
  const cfgPath = path.join(dataRoot, ".career-ops-web", "server-control-config.json");
  if (!fs.existsSync(cfgPath)) return { targets: 0, copiedRows: 0, errors: [] };
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  } catch {
    return { targets: 0, copiedRows: 0, errors: ["invalid server-control-config.json"] };
  }
  const dbs = Array.isArray(cfg?.databases) ? cfg.databases : [];
  const replicas = dbs.filter(
    (d) =>
      d &&
      d.enabled !== false &&
      d.engine === "mysql" &&
      d.role === "replica" &&
      d.replicationMode === "async_replica" &&
      d.host &&
      d.database &&
      d.username,
  );
  if (replicas.length === 0 || tables.length === 0) {
    return { targets: 0, copiedRows: 0, errors: [] };
  }
  const activeId = typeof cfg.activePrimaryDatabaseId === "string" ? cfg.activePrimaryDatabaseId.trim() : "";
  const activeProfile = activeId ? dbs.find((d) => d && d.id === activeId && d.engine === "mysql" && d.enabled !== false) : null;
  const sourceOpts = activeProfile
    ? {
        host: activeProfile.host,
        port: Number(activeProfile.port || 3306),
        user: activeProfile.username,
        password: decryptVaultSecret(activeProfile.secretEnc),
        database: activeProfile.database,
        connectTimeout: 10000,
        ...(buildAgentMysqlSslOptions(activeProfile.sslMode || "required", activeProfile.caCertPemEnc)
          ? { ssl: buildAgentMysqlSslOptions(activeProfile.sslMode || "required", activeProfile.caCertPemEnc) }
          : {}),
      }
    : resolveEnvMysqlOptions();

  const mysql = await import("mysql2/promise");
  const errors = [];
  let copiedRows = 0;
  let srcConn;
  try {
    srcConn = await mysql.createConnection(sourceOpts);
    for (const replica of replicas) {
      if (replica.id === activeId) continue;
      let dstConn;
      try {
        const dstSsl = buildAgentMysqlSslOptions(replica.sslMode || "required", replica.caCertPemEnc);
        dstConn = await mysql.createConnection({
          host: replica.host,
          port: Number(replica.port || 3306),
          user: replica.username,
          password: decryptVaultSecret(replica.secretEnc),
          database: replica.database,
          connectTimeout: 10000,
          ...(dstSsl ? { ssl: dstSsl } : {}),
        });
        for (const table of tables) {
          if (!/^co_[a-z0-9_]+$/.test(table)) continue;
          const [createRows] = await srcConn.query(`SHOW CREATE TABLE \`${table}\``).catch(() => [[]]);
          if (!Array.isArray(createRows) || createRows.length === 0) continue;
          const ddl = createRows[0]["Create Table"];
          if (ddl && typeof ddl === "string") {
            const safeDdl = ddl.replace(/^CREATE TABLE\s+/i, "CREATE TABLE IF NOT EXISTS ");
            await dstConn.query(safeDdl);
          }
          const [rows] = await srcConn.query(`SELECT * FROM \`${table}\``);
          if (!Array.isArray(rows) || rows.length === 0) continue;
          const cols = Object.keys(rows[0]);
          const colList = cols.map((c) => `\`${c}\``).join(", ");
          const updateList = cols.map((c) => `\`${c}\`=VALUES(\`${c}\`)`).join(", ");
          const placeholders = cols.map(() => "?").join(", ");
          const sql = `INSERT INTO \`${table}\` (${colList}) VALUES (${placeholders}) ON DUPLICATE KEY UPDATE ${updateList}`;
          for (const row of rows) {
            await dstConn.query(sql, cols.map((c) => row[c]));
            copiedRows += 1;
          }
        }
      } catch (err) {
        errors.push(`${replica.id}: ${redactAgentText(err instanceof Error ? err.message : String(err))}`);
      } finally {
        if (dstConn) await dstConn.end().catch(() => {});
      }
    }
  } catch (err) {
    errors.push(`source: ${redactAgentText(err instanceof Error ? err.message : String(err))}`);
  } finally {
    if (srcConn) await srcConn.end().catch(() => {});
  }
  return { targets: replicas.length, copiedRows, errors };
}

const ALLOWED_ACTIONS = new Set([
  "tunnel.start",
  "tunnel.stop",
  "tunnel.restart",
  "dns.failover_vps1",
  "dns.failover_vps2",
  "service.restart_web",
  "worker.start",
  "worker.stop",
  "worker.restart",
  "sync.backup_now",
  "sync.restore_only_empty",
  "replication.catch_up",
]);

async function executeAllowlistedAction(root, action, params) {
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
    case "worker.stop":
      try {
        execFileSync("pkill", ["-f", "[s]cheduled-jobs-runner.mjs"], { stdio: "pipe", timeout: 10000 });
        return "scheduled-jobs-runner stopped";
      } catch {
        return "scheduled-jobs-runner not running";
      }
    case "worker.start": {
      const workerScript = path.join(root, "web/scripts/scheduled-jobs-runner.mjs");
      const outFd = fs.openSync("/tmp/co-worker.log", "a");
      const child = spawn(process.execPath, [workerScript], {
        cwd: root,
        detached: true,
        stdio: ["ignore", outFd, outFd],
      });
      child.unref();
      fs.closeSync(outFd);
      return `scheduled-jobs-runner started (pid=${child.pid || "unknown"})`;
    }
    case "worker.restart": {
      try {
        execFileSync("pkill", ["-f", "[s]cheduled-jobs-runner.mjs"], { stdio: "pipe", timeout: 10000 });
      } catch {
      }
      const workerScript = path.join(root, "web/scripts/scheduled-jobs-runner.mjs");
      const outFd = fs.openSync("/tmp/co-worker.log", "a");
      const child = spawn(process.execPath, [workerScript], {
        cwd: root,
        detached: true,
        stdio: ["ignore", outFd, outFd],
      });
      child.unref();
      fs.closeSync(outFd);
      return `scheduled-jobs-runner restarted (pid=${child.pid || "unknown"})`;
    }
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
      await pullServerControlConfigFromU3(dataRoot);
      const rep = await runMysqlAsyncReplication(root, dataRoot, tables);
      const hasErrors = rep.errors.length > 0;
      for (const ev of pending) {
        ev.attempts = Number(ev.attempts || 0) + 1;
        if (hasErrors) {
          ev.status = ev.attempts >= 5 ? "failed" : "pending";
          ev.lastError = rep.errors.join("; ").slice(0, 300);
        } else {
          ev.status = "applied";
          delete ev.lastError;
        }
      }
      const tmp = `${outboxPath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmp, `${JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), events }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      fs.renameSync(tmp, outboxPath);
      if (hasErrors) {
        throw new Error(`replica errors=${rep.errors.join("; ")}`.slice(0, 400));
      }
      return `applied=${pending.length} replicas=${rep.targets} rows=${rep.copiedRows} tables=${tables.join(",") || "-"} ${output}`.slice(0, 500);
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
  loadEnvFileIfPresent(path.join(root, ".env.local"));
  await pullServerControlConfigFromU3(dataRoot);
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
      const output = await executeAllowlistedAction(root, cmd.action, cmd.params || {});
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
