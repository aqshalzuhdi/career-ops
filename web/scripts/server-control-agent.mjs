#!/usr/bin/env node

import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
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

function loadAgentEnvFiles(root) {
  loadEnvFileIfPresent(path.join(root, ".env.agent"));
  loadEnvFileIfPresent(path.join(root, ".env.mysql"));
  loadEnvFileIfPresent(path.join(root, ".env.u3"));
  loadEnvFileIfPresent(path.join(root, ".env.local"));
  loadEnvFileIfPresent(path.join(root, ".env"));
  loadEnvFileIfPresent(path.join(root, "web", ".env.local"));
  loadEnvFileIfPresent(path.join(root, "web", ".env"));
}


function generateSnapshotId() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}_${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
  const rand = crypto.randomBytes(2).toString("hex");
  return `snap_${stamp}_${rand}`;
}

function readDbReplicationStatusMap(dataRoot) {
  const fp = path.join(dataRoot, ".career-ops-web", "db-replication-status.json");
  if (!fs.existsSync(fp)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeDbReplicationStatus(dataRoot, dbId, entry) {
  try {
    const dir = path.join(dataRoot, ".career-ops-web");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const fp = path.join(dir, "db-replication-status.json");
    const map = readDbReplicationStatusMap(dataRoot);
    map[dbId] = { ...(map[dbId] || {}), ...entry, dbId, updatedAt: new Date().toISOString() };
    const tmp = `${fp}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, `${JSON.stringify(map, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, fp);
  } catch {
    // Non-fatal status file write error.
  }
}

async function runMysqlAsyncReplication(root, dataRoot, tables, targetIdFilter = "") {
  loadAgentEnvFiles(root);
  const cfgPath = path.join(dataRoot, ".career-ops-web", "server-control-config.json");
  if (!fs.existsSync(cfgPath)) return { targets: 0, copiedRows: 0, insertedRows: 0, updatedRows: 0, skippedRows: 0, errors: [] };
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
  } catch {
    return { targets: 0, copiedRows: 0, insertedRows: 0, updatedRows: 0, skippedRows: 0, errors: ["invalid server-control-config.json"] };
  }
  const dbs = Array.isArray(cfg?.databases) ? cfg.databases : [];
  const wantedId = String(targetIdFilter || "").trim();
  const replicas = dbs.filter((d) => {
    if (!d || d.enabled === false || d.engine !== "mysql" || !d.host || !d.database || !d.username) return false;
    if (wantedId) return d.id === wantedId;
    return d.role === "replica" && d.replicationMode === "async_replica";
  });
  if (replicas.length === 0 || tables.length === 0) {
    return { targets: 0, copiedRows: 0, insertedRows: 0, updatedRows: 0, skippedRows: 0, errors: [] };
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

  const toComparableMs = (val) => {
    if (val === null || val === undefined || val === "") return Number.NaN;
    if (val instanceof Date) return val.getTime();
    if (typeof val === "number" && Number.isFinite(val)) return val;
    const ms = Date.parse(String(val));
    return Number.isFinite(ms) ? ms : Number.NaN;
  };

  const mysql = await import("mysql2/promise");
  const errors = [];
  let insertedRows = 0;
  let updatedRows = 0;
  let skippedRows = 0;
  let srcConn;
  try {
    srcConn = await mysql.createConnection(sourceOpts);
    for (const replica of replicas) {
      if (activeId && replica.id === activeId) continue;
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

          // Inspect primary key columns and updated_at column for safe snapshot merge
          const [pkRows] = await srcConn.query(`SHOW KEYS FROM \`${table}\` WHERE Key_name = 'PRIMARY'`).catch(() => [[]]);
          const pkCols = (Array.isArray(pkRows) ? pkRows : [])
            .sort((a, b) => Number(a.Seq_in_index || 0) - Number(b.Seq_in_index || 0))
            .map((r) => String(r.Column_name || "").trim())
            .filter(Boolean);

          const normalizeMysqlParam = (val, isJsonCol) => {
            if (val === undefined || val === null) return null;
            if (Buffer.isBuffer(val) || val instanceof Date) return val;
            if (isJsonCol) {
              if (typeof val === "string") {
                try {
                  JSON.parse(val);
                  return val;
                } catch {
                  return JSON.stringify(val);
                }
              }
              return JSON.stringify(val);
            }
            if (typeof val === "object") {
              return JSON.stringify(val);
            }
            return val;
          };

          const [dstColRows] = await dstConn.query(`SHOW COLUMNS FROM \`${table}\``).catch(() => [[]]);
          const dstColMap = new Map();
          if (Array.isArray(dstColRows)) {
            for (const cr of dstColRows) {
              const colName = String(cr.Field || "").trim();
              if (!colName) continue;
              dstColMap.set(colName, String(cr.Type || "").toLowerCase());
            }
          }
          const jsonCols = new Set(
            [...dstColMap.entries()]
              .filter(([, colType]) => colType.includes("json"))
              .map(([colName]) => colName),
          );

          const BATCH_SIZE = 500;
          const [firstBatch] = await srcConn.query(`SELECT * FROM \`${table}\` LIMIT ? OFFSET 0`, [BATCH_SIZE]);
          if (!Array.isArray(firstBatch) || firstBatch.length === 0) continue;
          const srcCols = Object.keys(firstBatch[0]);
          const cols = dstColMap.size > 0 ? srcCols.filter((c) => dstColMap.has(c)) : srcCols;
          if (cols.length === 0) continue;
          const safePkCols = pkCols.filter((c) => cols.includes(c));
          const updatedCol = cols.find((c) => c.toLowerCase() === "updated_at") || "";
          const keyOf = (row) => JSON.stringify(safePkCols.map((c) => row[c] ?? null));

          const targetSnap = new Map();
          if (safePkCols.length > 0) {
            const selectCols = updatedCol ? [...new Set([...safePkCols, updatedCol])] : safePkCols;
            const selectSql = `SELECT ${selectCols.map((c) => `\`${c}\``).join(", ")} FROM \`${table}\``;
            const [dstSnapRows] = await dstConn.query(selectSql).catch(() => [[]]);
            if (Array.isArray(dstSnapRows)) {
              for (const r of dstSnapRows) {
                targetSnap.set(keyOf(r), updatedCol ? toComparableMs(r[updatedCol]) : Number.NaN);
              }
            }
          }

          const colList = cols.map((c) => `\`${c}\``).join(", ");
          const placeholders = cols.map(() => "?").join(", ");
          const insertSql = `INSERT IGNORE INTO \`${table}\` (${colList}) VALUES (${placeholders})`;
          const nonPkCols = cols.filter((c) => !safePkCols.includes(c));
          const updateSql =
            safePkCols.length > 0 && nonPkCols.length > 0
              ? `UPDATE \`${table}\` SET ${nonPkCols.map((c) => `\`${c}\` = ?`).join(", ")} WHERE ${safePkCols.map((c) => `\`${c}\` = ?`).join(" AND ")}`
              : "";

          await dstConn.beginTransaction();
          try {
            let offset = 0;
            let batch = firstBatch;
            while (Array.isArray(batch) && batch.length > 0) {
              for (const row of batch) {
                const vals = cols.map((c) => normalizeMysqlParam(row[c], jsonCols.has(c)));
                if (safePkCols.length === 0) {
                  await dstConn.query(insertSql, vals);
                  insertedRows += 1;
                  continue;
                }
                const k = keyOf(row);
                if (!targetSnap.has(k)) {
                  await dstConn.query(insertSql, vals);
                  insertedRows += 1;
                  continue;
                }
                if (updatedCol && updateSql) {
                  const srcMs = toComparableMs(row[updatedCol]);
                  const dstMs = targetSnap.get(k);
                  if (Number.isFinite(srcMs) && (!Number.isFinite(dstMs) || srcMs > dstMs)) {
                    const updateVals = [
                      ...nonPkCols.map((c) => normalizeMysqlParam(row[c], jsonCols.has(c))),
                      ...safePkCols.map((c) => normalizeMysqlParam(row[c], jsonCols.has(c))),
                    ];
                    await dstConn.query(updateSql, updateVals);
                    updatedRows += 1;
                  } else {
                    skippedRows += 1;
                  }
                } else {
                  // Safe non-destructive fallback when table has no updated_at column
                  skippedRows += 1;
                }
              }
              if (batch.length < BATCH_SIZE) break;
              offset += batch.length;
              const [nextBatch] = await srcConn.query(`SELECT * FROM \`${table}\` LIMIT ? OFFSET ?`, [BATCH_SIZE, offset]);
              batch = nextBatch;
            }
            await dstConn.commit();
          } catch (tblErr) {
            await dstConn.rollback().catch(() => {});
            const msg = `${replica.id}.${table}: ${redactAgentText(tblErr instanceof Error ? tblErr.message : String(tblErr))}`;
            errors.push(msg);
            appendAgentAuditLog(dataRoot, { level: "error", category: "error_trace", action: "replication.snapshot", status: "failed", detail: msg });
          }
        }
      } catch (err) {
        const msg = `${replica.id}: ${redactAgentText(err instanceof Error ? err.message : String(err))}`;
        errors.push(msg);
        appendAgentAuditLog(dataRoot, { level: "error", category: "error_trace", action: "replication.snapshot", status: "failed", detail: msg });
      } finally {
        if (dstConn) await dstConn.end().catch(() => {});
      }
    }
  } catch (err) {
    const msg = `source: ${redactAgentText(err instanceof Error ? err.message : String(err))}`;
    errors.push(msg);
    appendAgentAuditLog(dataRoot, { level: "error", category: "error_trace", action: "replication.snapshot", status: "failed", detail: msg });
  } finally {
    if (srcConn) await srcConn.end().catch(() => {});
  }
  const snapshotId = generateSnapshotId();
  const sourceLabel = activeProfile?.name || activeProfile?.id || "env-mysql";
  const sourceId = activeProfile?.id || "env-mysql";
  for (const replica of replicas) {
    const rName = replica.name || replica.id;
    const rErrs = errors.filter((e) => String(e).startsWith(`${replica.id}:`) || String(e).startsWith(`${replica.id}.`) || String(e).startsWith("source:"));
    if (rErrs.length > 0) {
      const errMsg = rErrs.join(" | ").slice(0, 400);
      writeDbReplicationStatus(dataRoot, replica.id, {
        dbName: rName,
        sourceDbId: sourceId,
        sourceDbName: sourceLabel,
        snapshotId,
        status: "failed",
        lastError: errMsg,
        message: `${sourceLabel} -> ${rName} failed (${snapshotId}): ${errMsg}`,
      });
    } else {
      const msg = `${sourceLabel} synced snapshot ${snapshotId} -> ${rName} (copied=${insertedRows + updatedRows}, ins=${insertedRows}, upd=${updatedRows}, skip=${skippedRows})`;
      writeDbReplicationStatus(dataRoot, replica.id, {
        dbName: rName,
        sourceDbId: sourceId,
        sourceDbName: sourceLabel,
        snapshotId,
        status: "synced",
        copiedRows: insertedRows + updatedRows,
        insertedRows,
        updatedRows,
        skippedRows,
        lastError: null,
        message: msg,
      });
      appendAgentAuditLog(dataRoot, {
        level: "info",
        category: "replication",
        action: "replication.snapshot",
        status: "succeeded",
        detail: msg,
      });
    }
  }
  return {
    snapshotId,
    sourceDbId: sourceId,
    sourceDbName: sourceLabel,
    targets: replicas.length,
    copiedRows: insertedRows + updatedRows,
    insertedRows,
    updatedRows,
    skippedRows,
    errors,
  };
}

const ALLOWED_ACTIONS = new Set([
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
  "sync.backup_now",
  "sync.restore_only_empty",
  "replication.catch_up",
  "replication.full_sync",
  "storage.clone_empty",
  "redis.clone_empty",
]);

const OUTBOX_ACTIONS = new Set([
  "replication.full_sync",
  "replication.catch_up",
  "storage.clone_empty",
  "redis.clone_empty",
]);

function resolveOutboxEventsForCommand(dataRoot, commandId, status, errorMsg) {
  try {
    const outboxPath = path.join(dataRoot, ".career-ops-web", "replication-outbox.json");
    if (!fs.existsSync(outboxPath)) return;
    const outbox = JSON.parse(fs.readFileSync(outboxPath, "utf8"));
    const events = Array.isArray(outbox?.events) ? outbox.events : [];
    let touched = false;
    const nowIso = new Date().toISOString();
    const suffix = `:${commandId}`;
    for (const ev of events) {
      if (!ev || ev.status !== "pending") continue;
      if (commandId && typeof ev.pk === "string" && ev.pk.endsWith(suffix)) {
        ev.attempts = Number(ev.attempts || 0) + 1;
        ev.updatedAt = nowIso;
        ev.status = status === "applied" ? "applied" : "failed";
        if (ev.status === "failed" && errorMsg) {
          ev.lastError = redactAgentText(errorMsg).slice(0, 300);
        } else {
          delete ev.lastError;
        }
        touched = true;
      }
    }
    if (touched) {
      const tmp = `${outboxPath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmp, `${JSON.stringify({ version: 1, updatedAt: nowIso, events }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      fs.renameSync(tmp, outboxPath);
    }
  } catch {
  }
}

async function runStorageCloneEmpty(source, target) {
  const { S3Client, ListObjectsV2Command, GetObjectCommand, PutObjectCommand } = await import("@aws-sdk/client-s3");
  const makeClient = (profile) =>
    new S3Client({
      region: profile.region || "auto",
      endpoint: profile.endpoint || undefined,
      forcePathStyle: Boolean(profile.endpoint),
      credentials: {
        accessKeyId: decryptVaultSecret(profile.accessKeyEnc),
        secretAccessKey: decryptVaultSecret(profile.secretKeyEnc),
      },
    });
  const srcClient = makeClient(source);
  const dstClient = makeClient(target);
  const srcPrefix = String(source.prefix || "").replace(/^\/+/, "");
  const dstPrefix = String(target.prefix || "").replace(/^\/+/, "");

  const existingKeys = new Set();
  let dstToken;
  do {
    const res = await dstClient.send(new ListObjectsV2Command({
      Bucket: target.bucket,
      Prefix: dstPrefix || undefined,
      ContinuationToken: dstToken,
    }));
    for (const item of res.Contents || []) {
      if (item.Key) existingKeys.add(item.Key);
    }
    dstToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (dstToken);

  let copied = 0;
  let skipped = 0;
  let srcToken;
  do {
    const res = await srcClient.send(new ListObjectsV2Command({
      Bucket: source.bucket,
      Prefix: srcPrefix || undefined,
      ContinuationToken: srcToken,
    }));
    for (const item of res.Contents || []) {
      if (!item.Key || item.Key.endsWith("/")) continue;
      const relKey = srcPrefix && item.Key.startsWith(srcPrefix) ? item.Key.slice(srcPrefix.length).replace(/^\/+/, "") : item.Key;
      const targetKey = dstPrefix ? `${dstPrefix.replace(/\/+$/, "")}/${relKey}` : relKey;
      if (existingKeys.has(targetKey)) {
        skipped += 1;
        continue;
      }
      const obj = await srcClient.send(new GetObjectCommand({ Bucket: source.bucket, Key: item.Key }));
      const bodyBytes = obj.Body ? await obj.Body.transformToByteArray() : new Uint8Array();
      await dstClient.send(new PutObjectCommand({
        Bucket: target.bucket,
        Key: targetKey,
        Body: bodyBytes,
        ContentType: obj.ContentType || "application/octet-stream",
      }));
      copied += 1;
    }
    srcToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (srcToken);
  return { copied, skipped };
}

function createRespClient(profile, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const port = Number(profile.port || 6379);
    const host = String(profile.host || "").trim();
    if (!host) return reject(new Error("Redis host is empty."));
    const sock = profile.tls
      ? tls.connect({ host, port, servername: host, rejectUnauthorized: true })
      : net.connect({ host, port });
    let buf = Buffer.alloc(0);
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        sock.destroy();
        reject(new Error(`Redis connect timeout (${host}:${port})`));
      }
    }, timeoutMs);

    const parseOne = () => {
      if (buf.length === 0) return null;
      const prefix = String.fromCharCode(buf[0]);
      const lineEnd = buf.indexOf("\r\n");
      if (lineEnd === -1) return null;
      const line = buf.slice(1, lineEnd).toString("utf8");
      if (prefix === "+" || prefix === "-" || prefix === ":") {
        buf = buf.slice(lineEnd + 2);
        if (prefix === "-") return { err: new Error(line) };
        return { val: prefix === ":" ? Number(line) : line };
      }
      if (prefix === "$") {
        const len = Number(line);
        if (len === -1) {
          buf = buf.slice(lineEnd + 2);
          return { val: null };
        }
        const total = lineEnd + 2 + len + 2;
        if (buf.length < total) return null;
        const data = buf.slice(lineEnd + 2, lineEnd + 2 + len);
        buf = buf.slice(total);
        return { val: data };
      }
      if (prefix === "*") {
        const count = Number(line);
        if (count === -1) {
          buf = buf.slice(lineEnd + 2);
          return { val: null };
        }
        const save = buf;
        buf = buf.slice(lineEnd + 2);
        const items = [];
        for (let i = 0; i < count; i += 1) {
          const item = parseOne();
          if (!item) {
            buf = save;
            return null;
          }
          if (item.err) return item;
          items.push(item.val);
        }
        return { val: items };
      }
      return { err: new Error(`Unsupported RESP prefix: ${prefix}`) };
    };

    let currentWaiter = null;
    sock.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (currentWaiter) {
        const res = parseOne();
        if (res) {
          const w = currentWaiter;
          currentWaiter = null;
          if (res.err) w.reject(res.err);
          else w.resolve(res.val);
        }
      }
    });
    sock.on("error", (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      } else if (currentWaiter) {
        const w = currentWaiter;
        currentWaiter = null;
        w.reject(err);
      }
    });

    const cmd = (...args) =>
      new Promise((resCmd, rejCmd) => {
        const parts = [`*${args.length}\r\n`];
        for (const a of args) {
          const b = Buffer.isBuffer(a) ? a : Buffer.from(String(a), "utf8");
          parts.push(`$${b.length}\r\n`);
          parts.push(b);
          parts.push("\r\n");
        }
        currentWaiter = { resolve: resCmd, reject: rejCmd };
        sock.write(Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p, "utf8")))));
      });

    sock.once(profile.tls ? "secureConnect" : "connect", async () => {
      clearTimeout(timer);
      settled = true;
      try {
        const secret = decryptVaultSecret(profile.secretEnc);
        if (secret) {
          if (profile.username) await cmd("AUTH", profile.username, secret);
          else await cmd("AUTH", secret);
        }
        resolve({ cmd, close: () => sock.end() });
      } catch (authErr) {
        sock.destroy();
        reject(authErr);
      }
    });
  });
}

async function runRedisCloneEmpty(source, target) {
  const src = await createRespClient(source);
  const dst = await createRespClient(target);
  try {
    const match = source.keyPrefix ? `${source.keyPrefix}*` : "*";
    let cursor = "0";
    let copied = 0;
    let skipped = 0;
    do {
      const scanRes = await src.cmd("SCAN", cursor, "MATCH", match, "COUNT", "200");
      cursor = Buffer.isBuffer(scanRes?.[0]) ? scanRes[0].toString("utf8") : String(scanRes?.[0] ?? "0");
      const keys = Array.isArray(scanRes?.[1]) ? scanRes[1] : [];
      for (const rawKey of keys) {
        const keyStr = Buffer.isBuffer(rawKey) ? rawKey.toString("utf8") : String(rawKey);
        const typeRes = await src.cmd("TYPE", keyStr);
        const typeStr = String(typeRes || "");
        if (typeStr !== "string") {
          skipped += 1;
          continue;
        }
        const val = await src.cmd("GET", keyStr);
        if (val === null) {
          skipped += 1;
          continue;
        }
        const pttl = Number(await src.cmd("PTTL", keyStr));
        const setRes = pttl > 0
          ? await dst.cmd("SET", keyStr, val, "PX", String(pttl), "NX")
          : await dst.cmd("SET", keyStr, val, "NX");
        if (setRes === "OK") copied += 1;
        else skipped += 1;
      }
    } while (cursor !== "0");
    return { copied, skipped };
  } finally {
    src.close();
    dst.close();
  }
}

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
    case "dns.switch_active": {
      const targetId = String(params?.nodeId || "").trim();
      const safeTarget = targetId === "vps-1" ? "vps1" : targetId === "vps-2" ? "vps2" : targetId;
      const dnsScript = path.join(root, "scripts/deploy/co-dns-switch.sh");
      if ((safeTarget === "vps1" || safeTarget === "vps2") && fs.existsSync(dnsScript)) {
        execFileSync(dnsScript, [safeTarget], { stdio: "pipe", timeout: 20000 });
        const dataRootLocal = process.env.CAREER_OPS_DATA_ROOT?.trim() || root;
        const cfgPathLocal = path.join(dataRootLocal, ".career-ops-web", "server-control-config.json");
        if (fs.existsSync(cfgPathLocal)) {
          try {
            const cfgObj = JSON.parse(fs.readFileSync(cfgPathLocal, "utf8"));
            if (!cfgObj.tunnel) cfgObj.tunnel = {};
            cfgObj.tunnel.activeNodeId = targetId || (safeTarget === "vps1" ? "vps-1" : "vps-2");
            cfgObj.updatedAt = new Date().toISOString();
            const tmpPath = `${cfgPathLocal}.tmp.${process.pid}`;
            fs.writeFileSync(tmpPath, JSON.stringify(cfgObj, null, 2), { encoding: "utf8", mode: 0o600 });
            fs.renameSync(tmpPath, cfgPathLocal);
          } catch (persistErr) {
            appendAgentAuditLog(dataRootLocal, { level: "warn", category: "dns", action: "dns.switch_active", status: "persist_failed", detail: redactAgentText(persistErr instanceof Error ? persistErr.message : String(persistErr)) });
          }
        }
        return `DNS switched to ${targetId || safeTarget} (activeNodeId persisted)`;
      }
      const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || root;
      const cfgPath = path.join(dataRoot, ".career-ops-web", "server-control-config.json");
      if (fs.existsSync(cfgPath)) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
        const node = Array.isArray(cfg?.nodes) ? cfg.nodes.find((n) => n && n.id === targetId) : null;
        if (!node) throw new Error(`Target node not found: ${targetId}`);
        const content = String(node.tunnelTarget || node.egressIp || "").trim();
        const zoneId = String(cfg?.tunnel?.cfZoneId || "").trim();
        const recordName = String(cfg?.tunnel?.cfRecordName || "").trim();
        const apiToken = decryptVaultSecret(cfg?.tunnel?.cfApiTokenEnc).trim();
        if (zoneId && recordName && apiToken && content) {
          const isIp = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(content);
          const recType = isIp ? "A" : "CNAME";
          const listUrl = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/dns_records?name=${encodeURIComponent(recordName)}`;
          const listRes = await fetch(listUrl, { headers: { Authorization: `Bearer ${apiToken}` } });
          const listJson = await listRes.json();
          const rec = Array.isArray(listJson?.result) ? listJson.result[0] : null;
          if (!rec?.id) throw new Error(`Cloudflare DNS record not found: ${recordName}`);
          const updRes = await fetch(`https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/dns_records/${encodeURIComponent(rec.id)}`, {
            method: "PUT",
            headers: { Authorization: `Bearer ${apiToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ type: recType, name: recordName, content, proxied: true, ttl: 1 }),
          });
          if (!updRes.ok) throw new Error(`Cloudflare DNS update failed (${updRes.status})`);
          cfg.tunnel = { ...(cfg.tunnel || {}), activeNodeId: node.id };
          const tmp = `${cfgPath}.tmp.${process.pid}.${Date.now()}`;
          fs.writeFileSync(tmp, `${JSON.stringify(cfg, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
          fs.renameSync(tmp, cfgPath);
          return `DNS switched to ${node.id} (${recType} -> ${content})`;
        }
        throw new Error(`Missing Cloudflare DNS credentials or tunnelTarget/egressIp for ${targetId}`);
      }
      throw new Error(`Cannot switch DNS for ${targetId}: config not found`);
    }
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
    case "service.start":
    case "service.stop":
    case "service.restart": {
      const svc = String(params?.service || "").trim().toLowerCase();
      const op = action.split(".")[1];
      if (svc === "cloudflared" || svc === "tunnel") {
        if (op === "stop" || op === "restart") {
          try { execFileSync("pkill", ["-9", "-x", "cloudflared"], { stdio: "pipe", timeout: 10000 }); } catch {}
        }
        if (op === "start" || op === "restart") {
          execFileSync("/usr/local/bin/cf-watchdog.sh", [], { stdio: "pipe", timeout: 15000 });
        }
        return `service cloudflared ${op} done`;
      }
      if (svc === "ui-server" || svc === "web") {
        if (op === "stop" || op === "restart") {
          try { execFileSync("pkill", ["-9", "-f", "[u]i-server.mjs"], { stdio: "pipe", timeout: 10000 }); } catch {}
        }
        return `service ui-server ${op} signal sent (co-run will respawn if enabled)`;
      }
      if (svc === "worker" || svc === "scheduled-jobs-runner") {
        if (op === "stop" || op === "restart") {
          try { execFileSync("pkill", ["-f", "[s]cheduled-jobs-runner.mjs"], { stdio: "pipe", timeout: 10000 }); } catch {}
        }
        if (op === "start" || op === "restart") {
          const workerScript = path.join(root, "web/scripts/scheduled-jobs-runner.mjs");
          const outFd = fs.openSync("/tmp/co-worker.log", "a");
          const child = spawn(process.execPath, [workerScript], { cwd: root, detached: true, stdio: ["ignore", outFd, outFd] });
          child.unref();
          fs.closeSync(outFd);
        }
        return `service worker ${op} done`;
      }
      throw new Error(`Unsupported service for ${action}: ${svc || "(empty)"}`);
    }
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
    case "replication.full_sync": {
      const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || root;
      await pullServerControlConfigFromU3(dataRoot);
      const srcOpts = resolveActiveMysqlOptions(dataRoot);
      if (!srcOpts.host || !srcOpts.database || !srcOpts.user) {
        throw new Error("Active primary MySQL is not configured.");
      }
      const mysql = await import("mysql2/promise");
      let srcConn;
      let tables = [];
      try {
        srcConn = await mysql.createConnection(srcOpts);
        const [tblRows] = await srcConn.query("SHOW TABLES LIKE 'co_%'");
        tables = (Array.isArray(tblRows) ? tblRows : [])
          .map((row) => String(Object.values(row)[0] || "").trim())
          .filter((t) => /^co_[a-z0-9_]+$/.test(t));
      } finally {
        if (srcConn) await srcConn.end().catch(() => {});
      }
      if (tables.length === 0) return "0 co_* tables found on primary";
      const targetId = String(params?.targetId || "").trim();
      const rep = await runMysqlAsyncReplication(root, dataRoot, tables, targetId);
      if (rep.targets === 0) {
        throw new Error(targetId ? `Target database ${targetId} not found or disabled.` : "No eligible replica database found.");
      }
      if (rep.errors.length > 0) {
        throw new Error(`full_sync errors=${rep.errors.join("; ")}`.slice(0, 400));
      }
      return `full_sync targets=${rep.targets} tables=${tables.length} inserted=${rep.insertedRows} updated=${rep.updatedRows} skipped=${rep.skippedRows}`;
    }
    case "storage.clone_empty": {
      const targetId = String(params?.targetId || "").trim();
      if (!targetId) throw new Error("storage.clone_empty requires targetId.");
      const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || root;
      await pullServerControlConfigFromU3(dataRoot);
      const cfg = readJsonSafe(path.join(dataRoot, ".career-ops-web", "server-control-config.json"));
      const storages = Array.isArray(cfg?.objectStorages) ? cfg.objectStorages : [];
      const target = storages.find((s) => s.id === targetId);
      const source = storages.find((s) => s.id === cfg?.activePrimaryStorageId) || storages.find((s) => s.role === "primary" && s.id !== targetId);
      if (!source || !target) throw new Error("Source primary or target object storage not found.");
      if (source.id === target.id) throw new Error("Cannot clone storage onto itself.");
      try {
        const res = await runStorageCloneEmpty(source, target);
        return `storage.clone_empty source=${source.id} -> target=${target.id} copied=${res.copied} skipped=${res.skipped}`;
      } catch (err) {
        const detail = redactAgentText(err instanceof Error ? err.message : String(err));
        appendAgentAuditLog(dataRoot, { level: "error", category: "error_trace", action: "storage.clone_empty", status: "failed", detail });
        throw new Error(`storage.clone_empty failed: ${detail}`);
      }
    }
    case "redis.clone_empty": {
      const targetId = String(params?.targetId || "").trim();
      if (!targetId) throw new Error("redis.clone_empty requires targetId.");
      const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || root;
      await pullServerControlConfigFromU3(dataRoot);
      const cfg = readJsonSafe(path.join(dataRoot, ".career-ops-web", "server-control-config.json"));
      const list = Array.isArray(cfg?.redisProfiles) ? cfg.redisProfiles : [];
      const target = list.find((r) => r.id === targetId);
      const source = list.find((r) => r.id === cfg?.activePrimaryRedisId) || list.find((r) => r.role === "primary" && r.id !== targetId);
      if (!source || !target) throw new Error("Source primary or target Redis profile not found.");
      if (source.id === target.id) throw new Error("Cannot clone Redis onto itself.");
      try {
        const res = await runRedisCloneEmpty(source, target);
        return `redis.clone_empty source=${source.id} -> target=${target.id} copied=${res.copied} skipped=${res.skipped}`;
      } catch (err) {
        const detail = redactAgentText(err instanceof Error ? err.message : String(err));
        appendAgentAuditLog(dataRoot, { level: "error", category: "error_trace", action: "redis.clone_empty", status: "failed", detail });
        throw new Error(`redis.clone_empty failed: ${detail}`);
      }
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
    if (fs.existsSync(logFile)) {
      const sz = fs.statSync(logFile).size;
      if (sz > 10 * 1024 * 1024) {
        const bak = path.join(dir, "server-control-agent.log.1");
        try { fs.renameSync(logFile, bak); } catch {}
      }
    }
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

const AGENT_VERSION = "0.157.0";


function agentLog(agentName, message, isError = false) {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${pad(d.getDate())} ${pad(d.getMonth() + 1)} ${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const line = `[${stamp}] ${agentName} - [${String(message || "").trim()}]`;
  if (isError) console.error(line);
  else console.log(line);
}
const CREATE_NODE_HEARTBEATS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS co_server_node_heartbeats (
  node_id VARCHAR(64) PRIMARY KEY,
  hostname VARCHAR(160) NOT NULL,
  last_seen_at DATETIME NOT NULL,
  agent_version VARCHAR(32) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
`.trim();

function resolveActiveMysqlOptions(dataRoot) {
  const cfgPath = path.join(dataRoot, ".career-ops-web", "server-control-config.json");
  if (fs.existsSync(cfgPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      const activeId = typeof cfg?.activePrimaryDatabaseId === "string" ? cfg.activePrimaryDatabaseId.trim() : "";
      const dbs = Array.isArray(cfg?.databases) ? cfg.databases : [];
      const activeProfile = activeId
        ? dbs.find((d) => d && d.id === activeId && d.engine === "mysql" && d.enabled !== false && d.host && d.database && d.username)
        : null;
      if (activeProfile) {
        const decryptedPw = decryptVaultSecret(activeProfile.secretEnc);
        if (!decryptedPw && activeProfile.secretEnc) {
          agentLog("SERVER-CONTROL-AGENT", "active DB secretEnc could not be decrypted (check CAREER_OPS_VAULT_KEY); falling back to .env.mysql", true);
          const envOpts = resolveEnvMysqlOptions();
          if (envOpts.password) return envOpts;
        }
        const sslOpts = buildAgentMysqlSslOptions(activeProfile.sslMode || "required", activeProfile.caCertPemEnc);
        return {
          host: activeProfile.host,
          port: Number(activeProfile.port || 3306),
          user: activeProfile.username,
          password: decryptedPw,
          database: activeProfile.database,
          connectTimeout: 10000,
          ...(sslOpts ? { ssl: sslOpts } : {}),
        };
      }
    } catch {
    }
  }
  return resolveEnvMysqlOptions();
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

function verifyNodeAgentToken(nodeProfile, providedToken) {
  if (!nodeProfile) return { ok: true, mode: "unregistered" };
  const expectedHash = typeof nodeProfile.agentTokenHash === "string" ? nodeProfile.agentTokenHash.trim().toLowerCase() : "";
  const needsToken = nodeProfile.authMode === "token" || Boolean(expectedHash);
  if (!needsToken) return { ok: true, mode: "unauthenticated" };
  if (!providedToken) return { ok: false, reason: "Missing CAREER_OPS_NODE_TOKEN for token-authenticated node" };
  if (!expectedHash) return { ok: false, reason: "Node requires token auth but no agentTokenHash is configured" };
  const actualHash = crypto.createHash("sha256").update(providedToken, "utf8").digest("hex").toLowerCase();
  const a = Buffer.from(actualHash, "hex");
  const b = Buffer.from(expectedHash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: "Invalid CAREER_OPS_NODE_TOKEN" };
  }
  return { ok: true, mode: "token" };
}

function updateLocalNodeHeartbeat(dataRoot, nodeId) {
  const cfgPath = path.join(dataRoot, ".career-ops-web", "server-control-config.json");
  if (!fs.existsSync(cfgPath)) return;
  try {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    if (!Array.isArray(cfg?.nodes)) return;
    let touched = false;
    for (const node of cfg.nodes) {
      if (node && node.id === nodeId) {
        node.lastSeenAt = new Date().toISOString();
        node.agentVersion = AGENT_VERSION;
        touched = true;
      }
    }
    if (touched) {
      const tmp = `${cfgPath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmp, `${JSON.stringify(cfg, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      fs.renameSync(tmp, cfgPath);
    }
  } catch {
  }
}

async function processMysqlCommands(root, dataRoot, nodeId, once) {
  loadAgentEnvFiles(root);
  const connOpts = resolveActiveMysqlOptions(dataRoot);
  if (!connOpts.host || !connOpts.database || !connOpts.user) {
    if (once) agentLog("SERVER-CONTROL-AGENT", `mysql poll skipped: missing host/database/user (dataRoot=${dataRoot})`, true);
    return false;
  }
  let conn;
  try {
    const mysql = await import("mysql2/promise");
    conn = await mysql.createConnection(connOpts);
    await conn.query(CREATE_COMMANDS_TABLE_SQL);
    await conn.query(CREATE_NODE_HEARTBEATS_TABLE_SQL);
    await conn.query(
      "INSERT INTO co_server_node_heartbeats (node_id, hostname, last_seen_at, agent_version) VALUES (?, ?, UTC_TIMESTAMP(), ?) ON DUPLICATE KEY UPDATE hostname = VALUES(hostname), last_seen_at = UTC_TIMESTAMP(), agent_version = VALUES(agent_version)",
      [nodeId, os.hostname().slice(0, 160), AGENT_VERSION],
    );
    const [rows] = await conn.query(
      "SELECT id, action, target_node_id, params_json FROM co_server_commands WHERE status = 'pending' AND (target_node_id = ? OR target_node_id = 'all') ORDER BY requested_at ASC LIMIT 20",
      [nodeId],
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      if (once) agentLog("SERVER-CONTROL-AGENT", "no pending mysql commands");
      return true;
    }
    for (const row of rows) {
      const cmdId = String(row.id || "");
      const action = String(row.action || "");
      if (!cmdId || !ALLOWED_ACTIONS.has(action)) continue;
      const [claimRes] = await conn.query(
        "UPDATE co_server_commands SET status = 'running', claimed_by = ?, started_at = UTC_TIMESTAMP() WHERE id = ? AND status = 'pending'",
        [nodeId, cmdId],
      );
      if (!claimRes || Number(claimRes.affectedRows || 0) !== 1) continue;
      let params = {};
      if (typeof row.params_json === "string" && row.params_json.trim()) {
        try {
          params = JSON.parse(row.params_json);
        } catch {
          params = {};
        }
      }
      try {
        const output = await executeAllowlistedAction(root, action, params || {});
        if (OUTBOX_ACTIONS.has(action)) resolveOutboxEventsForCommand(dataRoot, cmdId, "applied");
        const safeOut = redactAgentText(output || "ok");
        await conn.query(
          "UPDATE co_server_commands SET status = 'succeeded', completed_at = UTC_TIMESTAMP(), result = ? WHERE id = ?",
          [safeOut, cmdId],
        );
        appendAgentAuditLog(dataRoot, {
          level: "info",
          category: "traffic",
          nodeId,
          commandId: cmdId,
          action,
          status: "succeeded",
          detail: safeOut,
        });
        agentLog("SERVER-CONTROL-AGENT", `mysql ${cmdId} ${action} -> succeeded`);
      } catch (err) {
        const msg = redactAgentText(err instanceof Error ? err.message : String(err));
        if (OUTBOX_ACTIONS.has(action)) resolveOutboxEventsForCommand(dataRoot, cmdId, "failed", msg);
        await conn.query(
          "UPDATE co_server_commands SET status = 'failed', completed_at = UTC_TIMESTAMP(), result = ? WHERE id = ?",
          [msg, cmdId],
        );
        appendAgentAuditLog(dataRoot, {
          level: "error",
          category: "error_trace",
          nodeId,
          commandId: cmdId,
          action,
          status: "failed",
          detail: msg,
        });
        await sendAutomationErrorCallback({ nodeId, commandId: cmdId, action, error: msg });
        agentLog("SERVER-CONTROL-AGENT", `mysql ${cmdId} ${action} -> failed: ${msg}`, true);
      }
    }
    return true;
  } catch (err) {
    const msg = redactAgentText(err instanceof Error ? err.message : String(err));
    agentLog("SERVER-CONTROL-AGENT", `mysql poll failed: ${msg}`, true);
    appendAgentAuditLog(dataRoot, {
      level: "error",
      category: "error_trace",
      nodeId,
      commandId: "mysql-poll",
      action: "agent.mysql_poll",
      status: "failed",
      detail: msg,
    });
    return false;
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

async function main() {
  const once = process.argv.includes("--once");
  const nodeArg = process.argv.find((a) => a.startsWith("--node="));
  const tokenArg = process.argv.find((a) => a.startsWith("--token="));
  const nodeId = nodeArg ? nodeArg.slice("--node=".length).trim() : process.env.CAREER_OPS_NODE_ID || "vps-1";
  const providedToken = tokenArg ? tokenArg.slice("--token=".length).trim() : (process.env.CAREER_OPS_NODE_TOKEN || "").trim();
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const root = (process.env.CAREER_OPS_CODE_ROOT || "").trim() ? path.resolve(process.cwd(), process.env.CAREER_OPS_CODE_ROOT.trim()) : path.resolve(scriptDir, "../..");
  const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || root;
  loadEnvFileIfPresent(path.join(root, ".env.mysql"));
  loadEnvFileIfPresent(path.join(root, ".env.local"));
  await pullServerControlConfigFromU3(dataRoot);

  const cfgPath = path.join(dataRoot, ".career-ops-web", "server-control-config.json");
  let nodeProfile = null;
  if (fs.existsSync(cfgPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      if (Array.isArray(cfg?.nodes)) {
        nodeProfile = cfg.nodes.find((n) => n && n.id === nodeId) || null;
      }
    } catch {
    }
  }
  const auth = verifyNodeAgentToken(nodeProfile, providedToken);
  if (!auth.ok) {
    agentLog("SERVER-CONTROL-AGENT", `auth rejected for ${nodeId}: ${auth.reason}`, true);
    appendAgentAuditLog(dataRoot, {
      level: "error",
      category: "error_trace",
      nodeId,
      commandId: "auth-check",
      action: "agent.auth",
      status: "failed",
      detail: auth.reason,
    });
    process.exitCode = 1;
    return;
  }
  updateLocalNodeHeartbeat(dataRoot, nodeId);

  const handledByMysql = await processMysqlCommands(root, dataRoot, nodeId, once);
  if (handledByMysql) return;

  const queuePath = path.join(dataRoot, ".career-ops-web", "server-commands.json");
  if (!fs.existsSync(queuePath)) {
    if (once) agentLog("SERVER-CONTROL-AGENT", "no pending local commands");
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
      if (OUTBOX_ACTIONS.has(cmd.action)) resolveOutboxEventsForCommand(dataRoot, cmd.id, "applied");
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
      if (OUTBOX_ACTIONS.has(cmd.action)) resolveOutboxEventsForCommand(dataRoot, cmd.id, "failed", msg);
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
    agentLog("SERVER-CONTROL-AGENT", `local ${cmd.id} ${cmd.action} -> ${cmd.status}`, cmd.status === "failed");
  }

  if (!changed && once) {
    agentLog("SERVER-CONTROL-AGENT", "no pending local commands");
  }

  ensureScheduledJobsRunnerTick(root, dataRoot);
  await ensureAutoBackupAndReplication(root, dataRoot);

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


function ensureScheduledJobsRunnerTick(root, dataRoot) {
  try {
    if (fs.existsSync("/tmp/co-sync.building")) return;
    const cfgPath = path.join(dataRoot, ".career-ops-web", "server-control-config.json");
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      if (cfg?.schedulerPolicy?.globalPaused === true) return;
    }
    const runnerScript = path.join(root, "web", "scripts", "scheduled-jobs-runner.mjs");
    if (!fs.existsSync(runnerScript)) return;
    const nodeBin = process.execPath || "/usr/bin/node";
    const logFd = fs.openSync("/tmp/co-scheduler.log", "a");
    const child = spawn(
      "flock",
      ["-n", "/tmp/co-scheduler.lock", nodeBin, runnerScript, "--once"],
      {
        cwd: root,
        detached: true,
        stdio: ["ignore", logFd, logFd],
      },
    );
    child.on("error", () => {
      try {
        const fallback = spawn(nodeBin, [runnerScript, "--once"], {
          cwd: root,
          detached: true,
          stdio: ["ignore", logFd, logFd],
        });
        fallback.unref();
      } catch {
        // ignore fallback spawn error
      }
    });
    child.unref();
  } catch (err) {
    appendAgentAuditLog(dataRoot, {
      level: "error",
      category: "error_trace",
      action: "scheduler.keepalive",
      status: "failed",
      detail: redactAgentText(err instanceof Error ? err.message : String(err)),
    });
  }
}


const AUTO_SYNC_DEFAULT_TABLES = [
  "co_users",
  "co_user_settings",
  "co_scheduled_jobs",
  "co_job_runs",
  "co_job_offers",
  "co_webhook_profiles",
  "co_error_logs",
  "co_traffic_logs",
  "co_server_control_config",
];

async function ensureAutoBackupAndReplication(root, dataRoot) {
  try {
    if (fs.existsSync("/tmp/co-sync.building")) return;
    const cfgPath = path.join(dataRoot, ".career-ops-web", "server-control-config.json");
    if (!fs.existsSync(cfgPath)) return;
    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    if (cfg?.schedulerPolicy?.globalPaused === true) return;
    const backupIntervalMin = Math.max(15, Number(cfg?.schedulerPolicy?.backupIntervalMinutes || 360));
    const repIntervalSec = Math.max(30, Number(cfg?.schedulerPolicy?.replicationIntervalSec || 60));

    const statePath = path.join(dataRoot, ".career-ops-web", "server-control-auto-sync-state.json");
    let state = { lastBackupAtMs: 0, lastReplicationAtMs: 0 };
    if (fs.existsSync(statePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
        state = {
          lastBackupAtMs: Number(parsed?.lastBackupAtMs || 0),
          lastReplicationAtMs: Number(parsed?.lastReplicationAtMs || 0),
        };
      } catch {
      }
    }

    const now = Date.now();
    let changed = false;

    if (now - state.lastBackupAtMs >= backupIntervalMin * 60_000) {
      const backupScript = path.join(root, "web", "scripts", "sync-mysql-backup.mjs");
      if (fs.existsSync(backupScript)) {
        const snapId = generateSnapshotId();
        state.lastBackupAtMs = now;
        changed = true;
        appendAgentAuditLog(dataRoot, {
          level: "info",
          category: "backup",
          action: "auto_backup.snapshot",
          status: "started",
          detail: `Auto-backup snapshot ${snapId} triggered (interval=${backupIntervalMin}m)`,
        });
        const child = spawn(process.execPath || "/usr/bin/node", [backupScript, "--direction=backup", "--group=all"], {
          cwd: root,
          detached: true,
          stdio: "ignore",
        });
        child.unref();
      }
    }

    const hasAutoReplicas = Array.isArray(cfg?.databases)
      && cfg.databases.some((d) => d && d.enabled !== false && d.engine === "mysql" && d.role === "replica" && d.replicationMode === "async_replica");
    if (hasAutoReplicas && now - state.lastReplicationAtMs >= repIntervalSec * 1000) {
      state.lastReplicationAtMs = now;
      changed = true;
      const rep = await runMysqlAsyncReplication(root, dataRoot, AUTO_SYNC_DEFAULT_TABLES);
      appendAgentAuditLog(dataRoot, {
        level: rep.errors?.length ? "warn" : "info",
        category: "replication",
        action: "auto_replication.tick",
        status: rep.errors?.length ? "partial_failed" : "succeeded",
        detail: `${rep.sourceDbName || "primary"} snapshot=${rep.snapshotId || "-"} targets=${rep.targets} copied=${rep.copiedRows} errors=${rep.errors?.length || 0}`,
      });
    }

    if (changed) {
      fs.mkdirSync(path.dirname(statePath), { recursive: true, mode: 0o700 });
      const tmp = `${statePath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      fs.renameSync(tmp, statePath);
    }
  } catch (err) {
    appendAgentAuditLog(dataRoot, {
      level: "error",
      category: "error_trace",
      action: "auto_sync.tick",
      status: "failed",
      detail: redactAgentText(err instanceof Error ? err.message : String(err)),
    });
  }
}

void main();
