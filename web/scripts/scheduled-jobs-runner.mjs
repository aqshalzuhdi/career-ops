import crypto from "node:crypto";
#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import * as yaml from "js-yaml";
import { createHash } from "node:crypto";

function getStablePortalId(entry) {
  const existing = typeof entry?.id === "string" ? entry.id.trim() : "";
  if (existing && /^[a-zA-Z0-9_-]{3,80}$/.test(existing)) return existing;
  const name = String(entry?.name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const careersUrl = String(entry?.careers_url ?? entry?.api ?? "").trim().toLowerCase();
  const provider = String(entry?.provider ?? "auto").trim().toLowerCase();
  const hash = createHash("sha256").update(`${name}|${careersUrl}|${provider}`).digest("hex").slice(0, 12);
  return `portal_${hash}`;
}
import {
  isSafeScheduledId,
  withResourceLock,
  withScheduledStore,
} from "../src/lib/scheduled-jobs-store.mjs";
import { nextScheduledRun, onAllowedWeekday } from "../src/lib/scheduled-cadence.mjs";
import { isMainModule } from "../../lib/is-main-module.mjs";
import { scheduledRunnerResourcePath, scheduledStorePath } from "../src/lib/scheduled-runner-path.mjs";
import { getCareerOpsRoot } from "../../path-resolver.mjs";
import { pollLinkedInInbox } from "../../lib/linkedin-auto.mjs";
import { getProfilePath } from "../src/lib/core/profile-path.mjs";
import { scanFailureMessage } from "../src/lib/scheduled-scan-error.mjs";

const CODE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const MAX_RUNS = 100;
export const MAX_ATTEMPTS = 3;
export const SCAN_TIMEOUT_MS = 25 * 60 * 1_000;
const MIN_SCAN_TIMEOUT_MINUTES = 5;
const MAX_SCAN_TIMEOUT_MINUTES = 600;
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;
export const QUEUE_CLAIM_STALE_MS = 30 * 1_000;

const nowIso = () => new Date().toISOString();

export const nextFutureRun = nextScheduledRun;

export function enqueueDueJobs(store, nowMs = Date.now()) {
  let queued = 0;
  for (const job of store.jobs) {
    if (job.status !== "active") continue;
    const dueAt = job.nextRunAt || job.startAt;
    const dueMs = Date.parse(dueAt);
    if (!Number.isFinite(dueMs) || dueMs > nowMs) continue;

    const timezone = job.timezone || "UTC";
    // A run due on a day the job skips (its first run, or one saved before the
    // days changed) is passed over, and the schedule moves on. An allowed run
    // that came due after it and before this tick still queues once.
    const allowedDue = onAllowedWeekday(dueMs, timezone, job.weekdays)
      || Date.parse(nextScheduledRun(job.startAt, job.every, job.unit, dueMs, timezone, job.weekdays) ?? "") <= nowMs;
    if (allowedDue && !store.queue.some((item) => item.jobId === job.id)) {
      store.queue.push({ id: randomUUID(), jobId: job.id, queuedAt: new Date(nowMs).toISOString() });
      queued += 1;
    }

    const nextRunAt = nextScheduledRun(job.startAt, job.every, job.unit, nowMs, timezone, job.weekdays);
    if (nextRunAt) job.nextRunAt = nextRunAt;
    job.updatedAt = new Date(nowMs).toISOString();
  }
  return queued;
}

function claimIsStale(item, nowMs) {
  if (!item.claimToken || !item.claimedAt) return false;
  const claimedMs = Date.parse(item.claimedAt);
  return !Number.isFinite(claimedMs) || nowMs - claimedMs >= QUEUE_CLAIM_STALE_MS;
}

function claimQueueItem(store, item, job, nowMs) {
  if (item.claimToken && !claimIsStale(item, nowMs)) return null;
  if (item.claimToken) {
    const staleRun = item.runId && store.runs.find((run) => run.id === item.runId);
    if (staleRun) {
      staleRun.state = "queued";
      staleRun.message = "Requeued after an interrupted worker.";
    }
  }
  const claimToken = randomUUID();
  item.claimToken = claimToken;
  item.claimedAt = new Date(nowMs).toISOString();
  if (!item.runId || !isSafeScheduledId(item.runId)) item.runId = randomUUID();
  const run = store.runs.find((candidate) => candidate.id === item.runId);
  if (run) {
    run.state = "running";
    run.at = new Date(nowMs).toISOString();
    run.attempt = (run.attempt || 0) + 1;
  } else {
    store.runs.unshift({ id: item.runId, jobId: job.id, at: new Date(nowMs).toISOString(), state: "running", attempt: 1, engine: job.engine || "full" });
  }
  return { job: structuredClone(job), queueId: item.id, runId: item.runId, claimToken };
}

export function claimDueJob(store, nowMs = Date.now()) {
  for (const item of store.queue) {
    const job = store.jobs.find((candidate) => candidate.id === item.jobId && candidate.status === "active");
    if (!job) continue;
    const claim = claimQueueItem(store, item, job, nowMs);
    if (claim) return claim;
  }
  return null;
}

export function claimManualJob(store, jobId, nowMs = Date.now()) {
  const job = store.jobs.find((candidate) => candidate.id === jobId && candidate.status !== "deleted");
  if (!job) return null;
  let item = store.queue.find((candidate) => candidate.jobId === jobId);
  if (!item) {
    item = { id: randomUUID(), jobId, queuedAt: new Date(nowMs).toISOString() };
    store.queue.push(item);
  }
  return claimQueueItem(store, item, job, nowMs);
}

export const runnerResourcePath = scheduledRunnerResourcePath;

function numericFilter(value, fallback, minimum, maximum = Number.POSITIVE_INFINITY) {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.round(number)));
}

export function buildScanCommand(job) {
  const filters = job.filters || {};
  const sinceDays = numericFilter(filters.sinceDays, 7, 1);
  if (job.engine === "portals") {
    return {
      script: "scan.mjs",
      args: ["--since", String(sinceDays), "--quiet"],
    };
  }

  const ats = Array.isArray(filters.ats) && filters.ats.length
    ? filters.ats.join(",")
    : "greenhouse,lever,ashby,workday";
  const limit = numericFilter(filters.limitPerAts, 150, 50, 500);
  return {
    script: "scan-ats-full.mjs",
    args: ["--since", String(sinceDays), "--ats", ats, "--limit", String(limit), "--json"],
  };
}

export function readLatestScanRunMetrics(root, sinceMs = 0) {
  const filePath = path.join(root, "data", "scan-runs.tsv");
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf8").trim();
    if (!raw) return null;
    const lines = raw.split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return null;
    const last = lines[lines.length - 1];
    const cols = last.split("\t");
    const ts = Date.parse(cols[0] || "");
    if (sinceMs > 0 && Number.isFinite(ts) && ts + 2000 < sinceMs) return null;
    const num = (i) => {
      const v = Number(cols[i]);
      return Number.isFinite(v) ? v : 0;
    };
    return {
      timestamp: cols[0] || "",
      status: cols[1] || "",
      companies: num(2),
      boards: num(3),
      found: num(4),
      filteredTitle: num(5),
      filteredLocation: num(7),
      dupes: num(12),
      newAdded: num(13),
      errors: num(14),
      boardsFailed: num(19),
    };
  } catch {
    return null;
  }
}

export function computeScheduledJobHash({ company = "", title = "", url = "" } = {}) {
  const normText = (v) =>
    String(v || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  const normUrl = (raw) => {
    const clean = String(raw || "").trim();
    const hashIdx = clean.indexOf("#");
    const stripped = (hashIdx >= 0 ? clean.slice(0, hashIdx) : clean).toLowerCase();
    return stripped.length > 8 ? stripped.replace(/\/+$/, "") : stripped;
  };
  const key = `${normText(company)}|${normText(title)}|${normUrl(url)}`;
  return createHash("sha256").update(key).digest("hex");
}

export function appendMysqlSpoolRecord(codeRoot, record) {
  try {
    if (!codeRoot || !record || typeof record !== "object") return false;
    const file = path.join(codeRoot, ".mysql-spool.jsonl");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(record)}\n`, "utf8");
    return true;
  } catch {
    return false;
  }
}

export function buildWebhookLogHandlers(codeRoot, { jobId = "", runId = "", username = "system" } = {}) {
  const tsNow = () => new Date().toISOString();
  const baseReqId = runId || jobId || null;
  return {
    onTraffic: (evt) => {
      appendMysqlSpoolRecord(codeRoot, {
        type: "traffic_log",
        createdAt: tsNow(),
        attempts: 0,
        payload: {
          ts: tsNow(),
          requestId: evt?.correlationId || evt?.eventId || baseReqId,
          username,
          ip: "127.0.0.1",
          category: "webhook",
          method: String(evt?.method || "POST"),
          path: String(evt?.path || ""),
          status: Number(evt?.status || 0),
          detail: String(evt?.detail || "").slice(0, 500),
          durationMs: Number.isFinite(Number(evt?.durationMs)) ? Number(evt.durationMs) : null,
          userAgent: "career-ops-scheduled-jobs-runner",
          authType: "webhook",
          tokenId: null,
          tokenName: jobId ? `scheduled:${jobId}` : null,
        },
      });
    },
    onError: (evt) => {
      appendMysqlSpoolRecord(codeRoot, {
        type: "error_log",
        createdAt: tsNow(),
        attempts: 0,
        payload: {
          ts: tsNow(),
          requestId: evt?.correlationId || evt?.eventId || baseReqId,
          username,
          ip: "127.0.0.1",
          source: "scheduled-scan-webhook",
          method: "POST",
          path: String(evt?.path || ""),
          status: Number(evt?.status || 0),
          errorName: String(evt?.errorCode || "WEBHOOK_ERROR"),
          errorMessage: String(evt?.message || "Webhook delivery failed").slice(0, 1000),
          fileName: "web/scripts/scheduled-jobs-runner.mjs",
          lineNumber: null,
          columnNumber: null,
          functionName: String(evt?.operation || "deliver_callback"),
          stackTrace: null,
          contextJson: JSON.stringify({
            jobId,
            runId,
            eventId: evt?.eventId || null,
            attempt: evt?.attempt ?? 1,
            severity: evt?.severity || "error",
          }),
        },
      });
    },
  };
}

export const UNCATEGORIZED_COMPANY = "Company Uncategorized";

export function isGenericPortalSource(value) {
  const s = String(value || "").trim().toLowerCase();
  return !s || /^(generic([_-]web([_-]api)?)?|scheduled([_-]?\s*scans?)?|unknown|default|career-ops|local-parser|.+-api)$/i.test(s);
}

export function readLatestPipelineOffers(root, maxItems = 0, portalKey = "") {
  const limit = Math.min(25, Math.max(0, Number(maxItems) || 0));
  if (limit === 0) return [];
  const filePath = path.join(root, "data", "pipeline.md");
  try {
    if (!fs.existsSync(filePath)) return [];
    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    const entries = [];
    const rawPortalKey = String(portalKey || "").trim();
    const resolvedPortalKey = isGenericPortalSource(rawPortalKey) ? "" : rawPortalKey;
    for (const line of lines) {
      // Format 1: - [ ] https://url | Company | Title | Location
      const pipeMatch = line.match(/^\s*-\s*\[[^\]]*\]\s*(https?:\/\/\S+)\s*\|\s*(.+)$/i);
      if (pipeMatch) {
        const url = pipeMatch[1].trim();
        const cols = pipeMatch[2].split("|").map((c) => c.trim());
        const company = cols[0] || "";
        const title = cols[1] || company || url;
        const location = cols[2] || "";
        entries.push({
          title,
          url,
          applyUrl: url,
          ...(company ? { company } : {}),
          ...(location ? { location } : {}),
          ...(resolvedPortalKey ? { portalKey: resolvedPortalKey } : {}),
          jobHash: computeScheduledJobHash({ company, title, url }),
        });
        continue;
      }
      // Format 2: - [ ] [Title](https://url) — Company | Location
      const m = line.match(/^\s*-\s*\[[^\]]*\]\s*\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)(.*)$/i);
      if (!m) continue;
      const title = m[1].trim();
      const url = m[2].trim();
      const rest = (m[3] || "").replace(/^\s*[—–-]\s*/, "").trim();
      const parts = rest ? rest.split(/\s*[|·]\s*/) : [];
      const company = parts[0] ? parts[0].trim() : "";
      const location = parts[1] ? parts[1].trim() : "";
      entries.push({
        title,
        url,
        applyUrl: url,
        ...(company ? { company } : {}),
        ...(location ? { location } : {}),
        ...(resolvedPortalKey ? { portalKey: resolvedPortalKey } : {}),
        jobHash: computeScheduledJobHash({ company, title, url }),
      });
    }
    return entries.slice(-limit);
  } catch {
    return [];
  }
}

function readSelectedPortalNames(root, job) {
  try {
    const portalsPath = path.join(root, "portals.yml");
    if (!fs.existsSync(portalsPath)) return [];
    const base = yaml.load(fs.readFileSync(portalsPath, "utf8"));
    const available = Array.isArray(base?.tracked_companies) ? base.tracked_companies : [];
    const selection = job?.portalSelection ?? { mode: "all_enabled" };
    if (selection.mode === "selected" && Array.isArray(selection.portalIds)) {
      const ids = new Set(selection.portalIds.map((id) => String(id).trim()).filter(Boolean));
      return available
        .filter((p) => p && typeof p === "object" && p.enabled !== false && ids.has(getStablePortalId(p)))
        .map((p) => String(p.name || getStablePortalId(p)).trim())
        .filter(Boolean)
        .slice(0, 25);
    }
    return available
      .filter((p) => p && typeof p === "object" && p.enabled !== false)
      .map((p) => String(p.name || getStablePortalId(p)).trim())
      .filter(Boolean)
      .slice(0, 25);
  } catch {
    return [];
  }
}


const BREAKDOWN_REASON_LABEL = {
  added: "Lolos filter & ditambahkan",
  skipped_title: "Title tidak cocok Target Role / kena Exclude",
  skipped_location: "Lokasi tidak masuk Allow / kena Block",
  skipped_age: "Melebihi batas umur posting",
  skipped_dup: "Duplikat dari scan/pipeline sebelumnya",
  skipped_experience: "Di luar rentang pengalaman",
  skipped_expired: "Lowongan sudah kedaluwarsa",
  skipped_no_apply_control: "Tidak ada tombol Apply di halaman",
};

function loadMysqlEnvFromDisk(root) {
  for (const envPath of [
    path.join(root, ".env.mysql"),
    path.join(root, "web", ".env.mysql"),
    path.join(root, ".env.agent"),
    path.join(root, ".env.local"),
    path.join(root, "web", ".env.local"),
  ]) {
    try {
      if (!fs.existsSync(envPath)) continue;
      const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const m = trimmed.match(/^(?:export\s+)?([A-Z0-9_]+)=(.*)$/);
        if (m && !process.env[m[1]]) {
          process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
        }
      }
    } catch {
    }
  }
}

function buildMysqlConnectionOptions(env = process.env) {
  const rawUrl = String(env.MYSQL_URL || env.CAREER_OPS_MYSQL_URL || "").trim();
  const hasHost = Boolean(String(env.MYSQL_HOST || "").trim());
  if (!rawUrl && !hasHost) return null;
  let opts;
  if (rawUrl) {
    const parsed = new URL(rawUrl);
    opts = {
      host: parsed.hostname,
      port: Number(parsed.port || "3306"),
      user: decodeURIComponent(parsed.username || "career_ops"),
      password: decodeURIComponent(parsed.password || ""),
      database: parsed.pathname.replace(/^\//, "") || "career_ops",
      connectTimeout: 10000,
    };
  } else {
    opts = {
      host: env.MYSQL_HOST || "127.0.0.1",
      port: Number(env.MYSQL_PORT || "3306"),
      user: env.MYSQL_USER || "career_ops",
      password: env.MYSQL_PASSWORD || "",
      database: env.MYSQL_DATABASE || "career_ops",
      connectTimeout: 10000,
      timezone: "Z",
    };
  }
  opts.timezone = "Z";
  const caPath = String(env.MYSQL_SSL_CA || "").trim();
  const sslMode = String(env.MYSQL_SSL || "").trim().toUpperCase();
  if (caPath && fs.existsSync(caPath)) {
    opts.ssl = { ca: fs.readFileSync(caPath, "utf8"), rejectUnauthorized: true };
  } else if (sslMode === "REQUIRED" || sslMode === "TRUE" || sslMode === "1") {
    opts.ssl = { rejectUnauthorized: false };
  } else if (sslMode === "VERIFY_CA" || sslMode === "VERIFY_IDENTITY") {
    opts.ssl = { rejectUnauthorized: true };
  }
  return opts;
}

function readBreakdownJsonlFile(filePath, maxRows = 2000) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return { rows: [], companyCounts: {} };
    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    const rows = [];
    const companyCounts = {};
    for (const line of lines) {
      if (!line.trim()) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const status = String(parsed?.status || "").trim();
      if (!(status in BREAKDOWN_REASON_LABEL)) continue;
      const company = String(parsed?.company || parsed?.portal || "").trim();
      const portal = String(parsed?.portal || "").trim();
      const bucket = company || portal || "Unknown";
      companyCounts[bucket] = (companyCounts[bucket] || 0) + 1;
      if (rows.length < maxRows) {
        const rawOffer = status === "added" && parsed?.rawOffer && typeof parsed.rawOffer === "object"
          ? parsed.rawOffer
          : null;
        rows.push({
          company: company.slice(0, 255),
          title: String(parsed?.title || "").trim().slice(0, 500),
          location: String(parsed?.location || "").trim().slice(0, 255),
          portal: portal.slice(0, 255),
          url: String(parsed?.url || "").trim().slice(0, 2000),
          status,
          reason: BREAKDOWN_REASON_LABEL[status],
          ...(rawOffer ? { rawOffer } : {}),
        });
      }
    }
    return { rows, companyCounts };
  } catch {
    return { rows: [], companyCounts: {} };
  }
}

export function readFullRunBreakdownFromHistory(root, startOffsetBytes = 0, { maxRows = 2000, maxReadBytes = 1024 * 1024 } = {}) {
  const historyPath = path.join(root, "data", "scan-history.tsv");
  try {
    if (!fs.existsSync(historyPath)) return { rows: [], companyCounts: {} };
    const stat = fs.statSync(historyPath);
    const total = Number(stat.size) || 0;
    const safeStart = Math.max(0, Math.min(Number(startOffsetBytes) || 0, total));
    if (total <= safeStart) return { rows: [], companyCounts: {} };
    const readStart = Math.max(safeStart, total - maxReadBytes);
    const readLen = total - readStart;
    if (readLen <= 0) return { rows: [], companyCounts: {} };
    const fd = fs.openSync(historyPath, "r");
    let chunk = "";
    try {
      const buf = Buffer.alloc(readLen);
      const bytesRead = fs.readSync(fd, buf, 0, readLen, readStart);
      chunk = buf.subarray(0, bytesRead).toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
    const rows = [];
    const companyCounts = {};
    const lines = chunk.split(/\r?\n/);
    if (readStart > safeStart && lines.length > 0) lines.shift();
    for (const line of lines) {
      if (!line) continue;
      const cols = line.split("\t");
      const status = String(cols[5] || "").trim();
      if (!(status in BREAKDOWN_REASON_LABEL)) continue;
      const company = String(cols[4] || cols[2] || "").trim();
      const portal = String(cols[2] || "").trim();
      const bucket = company || portal || "Unknown";
      companyCounts[bucket] = (companyCounts[bucket] || 0) + 1;
      if (rows.length < maxRows) {
        rows.push({
          company: company.slice(0, 255),
          title: String(cols[3] || "").trim().slice(0, 500),
          location: String(cols[6] || "").trim().slice(0, 255),
          portal: portal.slice(0, 255),
          url: String(cols[0] || "").trim().slice(0, 2000),
          status,
          reason: BREAKDOWN_REASON_LABEL[status],
        });
      }
    }
    return { rows, companyCounts };
  } catch {
    return { rows: [], companyCounts: {} };
  }
}

export function formatConciseBreakdownSummary(rolesFound, batchStats, companyCounts = {}) {
  const totalScanned = Number(batchStats?.found ?? 0);
  const filteredTitle = Number(batchStats?.filteredTitle ?? 0);
  const filteredLocation = Number(batchStats?.filteredLocation ?? 0);
  const dupes = Number(batchStats?.dupes ?? 0);
  const totalSkipped = filteredTitle + filteredLocation + dupes;
  const companyParts = Object.entries(companyCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, cnt]) => `${name} (${cnt})`);
  const fromPart = companyParts.length > 0 ? ` dari ${companyParts.join(", ")}` : "";
  const skipDetails = [];
  if (filteredTitle > 0) skipDetails.push(`${filteredTitle} title`);
  if (filteredLocation > 0) skipDetails.push(`${filteredLocation} location`);
  if (dupes > 0) skipDetails.push(`${dupes} dupe`);
  const skipSuffix = skipDetails.length > 0 ? ` (${skipDetails.join(", ")})` : "";
  if (!batchStats && totalSkipped === 0) {
    return `${rolesFound} role diproses${fromPart}.`;
  }
  return `${totalScanned} roles ter-scan${fromPart} · ${rolesFound} diproses · ${totalSkipped} di-skip${skipSuffix}.`;
}

function loadU3EnvFromDisk(root) {
  for (const envPath of [path.join(root, ".env.u3"), path.join(root, "web", ".env.u3")]) {
    try {
      if (!fs.existsSync(envPath)) continue;
      for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq === -1) continue;
        const k = trimmed.slice(0, eq).trim();
        const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
        if (k && !(k in process.env)) {
          process.env[k] = v;
        }
      }
    } catch {
    }
  }
}

async function uploadBackupToU3Worker(root, key, content, contentType = "application/json") {
  loadU3EnvFromDisk(root);
  if (process.env.CAREER_OPS_U3 === "0" || process.env.CAREER_OPS_STORAGE === "file") return false;
  const endpoint = String(process.env.U3_ENDPOINT || process.env.S3_ENDPOINT || "https://u3.altare.global").trim();
  const region = String(process.env.U3_REGION || process.env.S3_REGION || "auto").trim();
  const bucket = String(process.env.U3_BUCKET || process.env.S3_BUCKET || "").trim();
  const accessKeyId = String(process.env.U3_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = String(process.env.U3_SECRET_ACCESS_KEY || process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || "").trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return false;
  try {
    const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");
    const client = new S3Client({
      endpoint,
      region,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: true,
    });
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: Buffer.from(content, "utf8"),
      ContentType: contentType,
    }));
    return true;
  } catch (err) {
    console.error(`[u3-backup] failed for ${key}: ${err?.message || err}`);
    return false;
  }
}

async function downloadBackupFromU3Worker(root, key) {
  loadU3EnvFromDisk(root);
  if (process.env.CAREER_OPS_U3 === "0" || process.env.CAREER_OPS_STORAGE === "file") return null;
  const endpoint = String(process.env.U3_ENDPOINT || process.env.S3_ENDPOINT || "https://u3.altare.global").trim();
  const region = String(process.env.U3_REGION || process.env.S3_REGION || "auto").trim();
  const bucket = String(process.env.U3_BUCKET || process.env.S3_BUCKET || "").trim();
  const accessKeyId = String(process.env.U3_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = String(process.env.U3_SECRET_ACCESS_KEY || process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || "").trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  try {
    const { S3Client, GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = new S3Client({
      endpoint,
      region,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: true,
    });
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res?.Body) return null;
    if (typeof res.Body.transformToString === "function") {
      return await res.Body.transformToString("utf8");
    }
    const chunks = [];
    for await (const ch of res.Body) chunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
    return Buffer.concat(chunks).toString("utf8");
  } catch {
    return null;
  }
}

function writeAtomicUtf8(targetPath, content) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, content, "utf8");
  fs.renameSync(tmp, targetPath);
}

async function hydrateScanHistoryAndPipelineBeforeScan(root, username) {
  const safeUser = String(username || "default").replace(/[^a-z0-9_-]/gi, "").toLowerCase().slice(0, 64);
  if (!safeUser) return;
  loadMysqlEnvFromDisk(root);
  const mysqlOpts = buildMysqlConnectionOptions(process.env);
  const historyPath = path.join(root, "data", "scan-history.tsv");
  const pipelinePath = path.join(root, "data", "pipeline.md");
  const HISTORY_HEADER = "url\tfirst_seen\tportal\ttitle\tcompany\tstatus\tlocation\tlanguage\tlisting_key\tcloses_at";
  const PAGE_SIZE = 5000;

  let historyHydrated = false;
  let pipelineHydrated = false;

  // Priority 1: MySQL SOT
  if (mysqlOpts && process.env.CAREER_OPS_STORAGE !== "file") {
    let conn;
    try {
      const mysql = await import("mysql2/promise");
      try {
        conn = await mysql.createConnection(mysqlOpts);
      } catch (connErr) {
        if (!mysqlOpts.ssl && connErr?.code === "ER_SECURE_TRANSPORT_REQUIRED") {
          conn = await mysql.createConnection({ ...mysqlOpts, ssl: { rejectUnauthorized: false } });
        } else {
          throw connErr;
        }
      }

      try {
        const lines = [];
        let lastId = 0;
        while (true) {
          const [rows] = await conn.query(
            `SELECT id, url, first_seen, portal, title, company, status, location, language, listing_key, closes_at, raw_line
             FROM co_scan_history
             WHERE username = ? AND id > ?
             ORDER BY id ASC
             LIMIT ?`,
            [safeUser, lastId, PAGE_SIZE],
          );
          if (!Array.isArray(rows) || rows.length === 0) break;
          for (const r of rows) {
            lastId = Number(r.id) || lastId;
            const raw = String(r.raw_line || "").trim();
            if (raw) {
              lines.push(raw);
            } else {
              lines.push([
                r.url, r.first_seen, r.portal, r.title, r.company,
                r.status, r.location, r.language, r.listing_key, r.closes_at,
              ].map((v) => String(v ?? "")).join("\t"));
            }
          }
          if (rows.length < PAGE_SIZE) break;
        }
        if (lines.length > 0) {
          writeAtomicUtf8(historyPath, [HISTORY_HEADER, ...lines].join("\n") + "\n");
          historyHydrated = true;
        }
      } catch {
      }

      try {
        const bySection = new Map();
        let lastId = 0;
        let rowCount = 0;
        while (true) {
          const [rows] = await conn.query(
            `SELECT id, section, done, raw_line
             FROM co_pipeline_entries
             WHERE username = ? AND id > ?
             ORDER BY id ASC
             LIMIT ?`,
            [safeUser, lastId, PAGE_SIZE],
          );
          if (!Array.isArray(rows) || rows.length === 0) break;
          for (const r of rows) {
            lastId = Number(r.id) || lastId;
            const sec = String(r.section || "Pending").trim() || "Pending";
            const done = Number(r.done) === 1;
            let raw = String(r.raw_line || "").trim();
            if (raw) {
              raw = raw.replace(/^-\s*\[[ xX]\]/, done ? "- [x]" : "- [ ]");
              if (!bySection.has(sec)) bySection.set(sec, []);
              bySection.get(sec).push(raw);
              rowCount++;
            }
          }
          if (rows.length < PAGE_SIZE) break;
        }
        if (rowCount > 0) {
          const out = ["# Pipeline", ""];
          for (const [sec, items] of bySection.entries()) {
            out.push(`## ${sec}`, ...items, "");
          }
          writeAtomicUtf8(pipelinePath, out.join("\n"));
          pipelineHydrated = true;
        }
      } catch {
      }
    } catch (err) {
      console.error(`[hydrate-sot] MySQL read failed, falling back to U3/local: ${err?.message || err}`);
    } finally {
      if (conn) await conn.end().catch(() => {});
    }
  }

  // Priority 2: U3 backup fallback
  if (!historyHydrated) {
    const u3Hist = await downloadBackupFromU3Worker(root, `users/${safeUser}/backups/scan-history/scan-history.tsv`);
    if (u3Hist && u3Hist.trim()) {
      writeAtomicUtf8(historyPath, u3Hist);
    }
  }
  if (!pipelineHydrated) {
    const u3Pipe = await downloadBackupFromU3Worker(root, `users/${safeUser}/backups/pipeline/pipeline.md`);
    if (u3Pipe && u3Pipe.trim()) {
      writeAtomicUtf8(pipelinePath, u3Pipe);
    }
  }
  // Priority 3: local working copy stays untouched if both MySQL & U3 are empty/unavailable.
}

async function persistOfferSnapshots(root, username, jobs) {
  if (!Array.isArray(jobs) || jobs.length === 0) return;
  const safeUser = String(username || "default").replace(/[^a-z0-9_-]/gi, "").toLowerCase().slice(0, 64);
  const eligible = jobs.filter((job) => {
    const hash = String(job?.jobHash || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
    return Boolean(hash && (job.description || job._custom || job.postedAt));
  });
  if (eligible.length === 0) return;

  loadMysqlEnvFromDisk(root);
  const mysqlOpts = buildMysqlConnectionOptions(process.env);
  let conn = null;
  if (mysqlOpts && process.env.CAREER_OPS_STORAGE !== "file") {
    try {
      const mysql = await import("mysql2/promise");
      try {
        conn = await mysql.createConnection(mysqlOpts);
      } catch (connErr) {
        if (!mysqlOpts.ssl && connErr?.code === "ER_SECURE_TRANSPORT_REQUIRED") {
          conn = await mysql.createConnection({ ...mysqlOpts, ssl: { rejectUnauthorized: false } });
        } else {
          throw connErr;
        }
      }
      await conn.query(`CREATE TABLE IF NOT EXISTS co_offer_snapshots (
        job_hash VARCHAR(64) NOT NULL,
        username VARCHAR(64) NOT NULL,
        portal VARCHAR(255) NOT NULL DEFAULT '',
        company VARCHAR(255) NOT NULL DEFAULT '',
        title VARCHAR(500) NOT NULL DEFAULT '',
        url TEXT NULL,
        payload_json LONGTEXT NOT NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (username, job_hash),
        INDEX idx_offer_snap_user_updated (username, updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    } catch (err) {
      console.error(`[offer-snapshots] MySQL connect failed: ${err?.code || ""} ${err?.message || err}`);
      if (conn) await conn.end().catch(() => {});
      conn = null;
    }
  }

  try {
    const userDir = path.join(root, "users", safeUser, ".career-ops-web", "offer-snapshots");
    const legacyDir = path.join(root, "data", "offer-snapshots");
    for (const job of eligible) {
      const hash = String(job.jobHash).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
      const payload = { savedAt: new Date().toISOString(), ...job, jobHash: hash };
      const jsonText = JSON.stringify(payload);
      if (conn) {
        try {
          await conn.query(
            `INSERT INTO co_offer_snapshots (job_hash, username, portal, company, title, url, payload_json)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               portal = VALUES(portal),
               company = VALUES(company),
               title = VALUES(title),
               url = VALUES(url),
               payload_json = VALUES(payload_json),
               updated_at = CURRENT_TIMESTAMP`,
            [
              hash,
              safeUser,
              String(payload.portalKey || "").slice(0, 255),
              String(payload.company || "").slice(0, 255),
              String(payload.title || "").slice(0, 500),
              payload.url ? String(payload.url).slice(0, 2000) : null,
              jsonText,
            ],
          );
        } catch (err) {
          console.error(`[offer-snapshots] MySQL insert failed for ${hash}: ${err?.message || err}`);
        }
      }
      await uploadBackupToU3Worker(root, `users/${safeUser}/backups/offer-snapshots/${hash}.json`, jsonText);
      try {
        for (const dir of [userDir, legacyDir]) {
          fs.mkdirSync(dir, { recursive: true });
          const target = path.join(dir, `${hash}.json`);
          const tmp = `${target}.tmp-${process.pid}`;
          fs.writeFileSync(tmp, jsonText, "utf8");
          fs.renameSync(tmp, target);
        }
      } catch (err) {
        console.error(`[offer-snapshots] local backup failed for ${hash}: ${err?.message || err}`);
      }
    }
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}


async function syncScanHistoryAndPipelineToMysql(root, username) {
  const safeUser = String(username || "default").replace(/[^a-z0-9_-]/gi, "").toLowerCase().slice(0, 64);
  if (!safeUser || process.env.CAREER_OPS_STORAGE === "file") return;
  loadMysqlEnvFromDisk(root);
  const mysqlOpts = buildMysqlConnectionOptions(process.env);
  if (!mysqlOpts) return;

  const historyPath = path.join(root, "data", "scan-history.tsv");
  const pipelinePath = path.join(root, "data", "pipeline.md");
  const hasHistory = fs.existsSync(historyPath);
  const hasPipeline = fs.existsSync(pipelinePath);
  if (!hasHistory && !hasPipeline) return;

  const BATCH_SIZE = 500;
  const now = Date.now();
  const sha = (s) => createHash("sha256").update(String(s || "").trim().toLowerCase()).digest("hex");

  let conn;
  try {
    const mysql = await import("mysql2/promise");
    try {
      conn = await mysql.createConnection(mysqlOpts);
    } catch (connErr) {
      if (!mysqlOpts.ssl && connErr?.code === "ER_SECURE_TRANSPORT_REQUIRED") {
        conn = await mysql.createConnection({ ...mysqlOpts, ssl: { rejectUnauthorized: false } });
      } else {
        throw connErr;
      }
    }

    if (hasHistory) {
      await conn.query(`CREATE TABLE IF NOT EXISTS co_scan_history (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(64) NOT NULL,
        url_hash CHAR(64) NOT NULL,
        url TEXT NOT NULL,
        first_seen VARCHAR(32) NOT NULL DEFAULT '',
        portal VARCHAR(255) NOT NULL DEFAULT '',
        title VARCHAR(500) NOT NULL DEFAULT '',
        company VARCHAR(255) NOT NULL DEFAULT '',
        status VARCHAR(64) NOT NULL DEFAULT 'added',
        location VARCHAR(255) NOT NULL DEFAULT '',
        language VARCHAR(32) NOT NULL DEFAULT '',
        listing_key VARCHAR(255) NOT NULL DEFAULT '',
        closes_at VARCHAR(32) NOT NULL DEFAULT '',
        raw_line MEDIUMTEXT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at BIGINT NOT NULL,
        UNIQUE KEY uniq_scan_hist_user_url (username, url_hash),
        INDEX idx_scan_hist_user_portal (username, portal),
        INDEX idx_scan_hist_user_seen (username, first_seen),
        INDEX idx_scan_hist_user_listing (username, listing_key),
        INDEX idx_scan_hist_user_status (username, status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

      const lines = fs.readFileSync(historyPath, "utf8").split(/\r?\n/);
      let headers = [];
      const rows = [];
      for (const line of lines) {
        if (!line.trim()) continue;
        const cols = line.split("\t");
        if (headers.length === 0 && cols[0].trim().toLowerCase() === "url") {
          headers = cols.map((h) => h.trim().toLowerCase());
          continue;
        }
        const get = (name, idx) => {
          if (headers.length > 0) {
            const hi = headers.indexOf(name);
            if (hi >= 0) return String(cols[hi] ?? "").trim();
          }
          return String(cols[idx] ?? "").trim();
        };
        const url = get("url", 0);
        if (!url || url.toLowerCase() === "url") continue;
        rows.push([
          safeUser,
          sha(url),
          url,
          get("first_seen", 1).slice(0, 32),
          get("portal", 2).slice(0, 255),
          get("title", 3).slice(0, 500),
          get("company", 4).slice(0, 255),
          (get("status", 5) || "added").slice(0, 64),
          get("location", 6).slice(0, 255),
          get("language", 7).slice(0, 32),
          get("listing_key", 8).slice(0, 255),
          get("closes_at", 9).slice(0, 32),
          line,
          now,
        ]);
      }
      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const chunk = rows.slice(i, i + BATCH_SIZE);
        const vals = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
        await conn.execute(
          `INSERT INTO co_scan_history
             (username, url_hash, url, first_seen, portal, title, company, status, location, language, listing_key, closes_at, raw_line, updated_at)
           VALUES ${vals}
           ON DUPLICATE KEY UPDATE
             portal = VALUES(portal),
             title = VALUES(title),
             company = VALUES(company),
             status = VALUES(status),
             location = VALUES(location),
             language = VALUES(language),
             listing_key = VALUES(listing_key),
             closes_at = VALUES(closes_at),
             raw_line = VALUES(raw_line),
             updated_at = VALUES(updated_at)`,
          chunk.flat(),
        );
      }
    }

    if (hasPipeline) {
      await conn.query(`CREATE TABLE IF NOT EXISTS co_pipeline_entries (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(64) NOT NULL,
        entry_hash CHAR(64) NOT NULL,
        url TEXT NOT NULL,
        section VARCHAR(64) NOT NULL DEFAULT 'Pending',
        done TINYINT(1) NOT NULL DEFAULT 0,
        company VARCHAR(255) NOT NULL DEFAULT '',
        title VARCHAR(500) NOT NULL DEFAULT '',
        location VARCHAR(255) NOT NULL DEFAULT '',
        raw_line MEDIUMTEXT NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at BIGINT NOT NULL,
        UNIQUE KEY uniq_pipe_user_entry (username, entry_hash),
        INDEX idx_pipe_user_done_sec (username, done, section),
        INDEX idx_pipe_user_updated (username, updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

      const lines = fs.readFileSync(pipelinePath, "utf8").split(/\r?\n/);
      let section = "Pending";
      const rows = [];
      for (const line of lines) {
        const trimmed = line.trim();
        const hm = trimmed.match(/^##\s+(.+)$/);
        if (hm) { section = hm[1].trim().slice(0, 64) || "Pending"; continue; }
        if (/^#\s+/.test(trimmed)) { section = "Pending"; continue; }
        const rm = trimmed.match(/^-\s*\[([ xX])\]\s*(.+)$/);
        if (!rm) continue;
        const done = rm[1].toLowerCase() === "x" ? 1 : 0;
        const body = rm[2].trim();
        const um = body.match(/https?:\/\/[^\s|)]+/i);
        const url = um ? um[0] : "";
        const parts = body.split("|").map((p) => p.trim());
        rows.push([
          safeUser,
          sha(url || body),
          url,
          section,
          done,
          (parts.length >= 2 ? parts[1] : "").slice(0, 255),
          (parts.length >= 3 ? parts[2] : "").slice(0, 500),
          (parts.length >= 4 && !/^\w+:/.test(parts[3]) ? parts[3] : "").slice(0, 255),
          trimmed,
          now,
        ]);
      }
      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const chunk = rows.slice(i, i + BATCH_SIZE);
        const vals = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
        await conn.execute(
          `INSERT INTO co_pipeline_entries
             (username, entry_hash, url, section, done, company, title, location, raw_line, updated_at)
           VALUES ${vals}
           ON DUPLICATE KEY UPDATE
             section = VALUES(section),
             done = VALUES(done),
             company = VALUES(company),
             title = VALUES(title),
             location = VALUES(location),
             raw_line = VALUES(raw_line),
             updated_at = VALUES(updated_at)`,
          chunk.flat(),
        );
      }
    }
  } catch (err) {
    console.error(`[scan-history-sync] MySQL sync failed: ${err?.message || err}`);
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
  if (hasHistory) {
    try {
      await uploadBackupToU3Worker(
        root,
        `users/${safeUser}/backups/scan-history/scan-history.tsv`,
        fs.readFileSync(historyPath, "utf8"),
        "text/tab-separated-values; charset=utf-8",
      );
    } catch {
    }
  }
  if (hasPipeline) {
    try {
      await uploadBackupToU3Worker(
        root,
        `users/${safeUser}/backups/pipeline/pipeline.md`,
        fs.readFileSync(pipelinePath, "utf8"),
        "text/markdown; charset=utf-8",
      );
    } catch {
    }
  }
}

async function persistRunBreakdownRows({ root, username, jobId, runId, rows }) {
  if (!Array.isArray(rows) || rows.length === 0) return { savedCount: 0, source: "none" };
  const safeUser = String(username || "default").replace(/[^a-z0-9_-]/gi, "").toLowerCase().slice(0, 64);
  const safeRun = String(runId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 120);
  const safeJob = String(jobId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 120);
  if (!safeUser || !safeRun || !safeJob) return { savedCount: 0, source: "none" };

  const sanitizedRows = rows.map((r) => {
    const raw = r?.rawOffer && typeof r.rawOffer === "object" ? r.rawOffer : {};
    const rawCompany = String(r?.company || "").trim();
    const rawPortal = String(r?.portal || "").trim();
    const company = String([raw.company, rawCompany, raw.portalName, rawPortal].find((c) => !isGenericPortalSource(c)) || UNCATEGORIZED_COMPANY).trim().slice(0, 255);
    const portal = String([raw.portalName, rawPortal, raw.portal, raw.portalUrl, company].find((c) => !isGenericPortalSource(c)) || UNCATEGORIZED_COMPANY).trim().slice(0, 255);
    return { ...r, company, portal };
  });

  loadMysqlEnvFromDisk(root);
  let savedToMysql = false;
  const mysqlOpts = buildMysqlConnectionOptions(process.env);
  if (mysqlOpts && process.env.CAREER_OPS_STORAGE !== "file") {
    try {
      const mysql = await import("mysql2/promise");
      let conn;
      try {
        conn = await mysql.createConnection(mysqlOpts);
      } catch (connErr) {
        if (!mysqlOpts.ssl && connErr?.code === "ER_SECURE_TRANSPORT_REQUIRED") {
          conn = await mysql.createConnection({ ...mysqlOpts, ssl: { rejectUnauthorized: false } });
        } else {
          throw connErr;
        }
      }
      try {
        await conn.query(`CREATE TABLE IF NOT EXISTS co_scheduled_scan_breakdowns (
          id BIGINT AUTO_INCREMENT PRIMARY KEY,
          run_id VARCHAR(120) NOT NULL,
          job_id VARCHAR(120) NOT NULL,
          username VARCHAR(64) NOT NULL,
          company VARCHAR(255) NOT NULL DEFAULT '',
          title VARCHAR(500) NOT NULL DEFAULT '',
          location VARCHAR(255) NOT NULL DEFAULT '',
          portal VARCHAR(255) NOT NULL DEFAULT '',
          url TEXT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'skipped_title',
          reason VARCHAR(255) NOT NULL DEFAULT '',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_scan_bd_run_status (run_id, status),
          INDEX idx_scan_bd_user_job (username, job_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
        const chunkSize = 200;
        for (let i = 0; i < sanitizedRows.length; i += chunkSize) {
          const chunk = sanitizedRows.slice(i, i + chunkSize);
          const placeholders = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
          const values = [];
          for (const r of chunk) {
            values.push(safeRun, safeJob, safeUser, r.company || "", r.title || "", r.location || "", r.portal || "", r.url || null, r.status || "skipped_title", r.reason || "");
          }
          await conn.query(
            `INSERT INTO co_scheduled_scan_breakdowns (run_id, job_id, username, company, title, location, portal, url, status, reason) VALUES ${placeholders}`,
            values,
          );
        }
        savedToMysql = true;
      } finally {
        await conn.end();
      }
    } catch (err) {
      savedToMysql = false;
      console.error(`[scheduled-scan-breakdown] MySQL save failed for ${safeRun}: ${err?.code || ""} ${err?.message || err}`);
    }
  }

  const compactRows = sanitizedRows.map(({ rawOffer: _rawOffer, ...rest }) => rest);
  const compactJson = JSON.stringify({
    runId: safeRun,
    jobId: safeJob,
    username: safeUser,
    updatedAt: new Date().toISOString(),
    rows: compactRows,
  });
  // 3-tier SOT: MySQL -> U3 backup -> local file fallback
  const savedToU3 = await uploadBackupToU3Worker(
    root,
    `users/${safeUser}/backups/scan-breakdowns/${safeRun}.json`,
    compactJson,
  );

  if (!savedToMysql && !savedToU3) {
    try {
      const target = path.join(root, "users", safeUser, ".career-ops-web", "scan-breakdowns", `${safeRun}.json`);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const tmp = `${target}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, compactJson, "utf8");
      fs.renameSync(tmp, target);
    } catch {
    }
  }
  return { savedCount: sanitizedRows.length, source: savedToMysql ? "mysql" : savedToU3 ? "u3" : "local" };
}

export function formatBatchSummaryMessage(rolesFound, batchStats) {
  if (!batchStats) {
    return `Scan finished with ${rolesFound} matching role${rolesFound === 1 ? "" : "s"}.`;
  }
  const parts = [`${batchStats.found ?? 0} found`];
  if (batchStats.filteredTitle > 0) parts.push(`${batchStats.filteredTitle} filtered by title`);
  if (batchStats.filteredLocation > 0) parts.push(`${batchStats.filteredLocation} filtered by location`);
  if (batchStats.dupes > 0) parts.push(`${batchStats.dupes} dupes`);
  parts.push(`${rolesFound} added`);
  if (batchStats.errors > 0) parts.push(`${batchStats.errors} error${batchStats.errors === 1 ? "" : "s"}`);
  return `Scan finished: ${parts.join(", ")}.`;
}

export function extractRolesFound(engine, stdout) {
  if (engine === "full") {
    try {
      const result = JSON.parse(stdout);
      return Number.isFinite(Number(result.postingsKept)) ? Number(result.postingsKept) : 0;
    } catch {
      return 0;
    }
  }
  const match = stdout.match(/New offers added:\s*(\d+)/i);
  return match ? Number(match[1]) : 0;
}

// An empty job list keeps the user's own portals.yml list instead of clearing it.
function listOrFallback(jobList, portalsList) {
  if (Array.isArray(jobList) && jobList.length) return jobList;
  return Array.isArray(portalsList) ? portalsList : [];
}

export function writeJobPortals(root, job) {
  if (!isSafeScheduledId(job.id)) throw new Error("Invalid scheduled job identifier.");
  const portalsPath = path.join(root, "portals.yml");
  const base = yaml.load(fs.readFileSync(portalsPath, "utf8"));
  if (!base || typeof base !== "object") throw new Error("portals.yml must contain a mapping");

  const usePortalConfig = job.usePortalConfig === true;
  const filters = usePortalConfig ? {} : (job.filters || {});
  const positive = Array.isArray(filters.positive)
    ? filters.positive.filter((value) => typeof value === "string" && value.trim())
    : [];
  const fallbackPositive = Array.isArray(base.title_filter?.positive)
    ? base.title_filter.positive.filter((value) => typeof value === "string" && value.trim())
    : [];
  if (!positive.length && !fallbackPositive.length) {
    throw new Error("Scheduled scans require title keywords in the job or portals.yml title_filter.positive.");
  }
  if (!usePortalConfig) {
    base.title_filter = {
      ...(base.title_filter || {}),
      positive: positive.length ? positive : fallbackPositive,
      negative: listOrFallback(filters.negative, base.title_filter?.negative),
    };
    if (base.title_filter_full) {
      base.title_filter_full = {
        ...base.title_filter_full,
        ...base.title_filter,
        negative: listOrFallback(filters.negative, base.title_filter_full.negative),
      };
    }
    base.location_filter = {
      ...(base.location_filter || {}),
      allow: listOrFallback(filters.allow, base.location_filter?.allow),
      block: listOrFallback(filters.block, base.location_filter?.block),
      block_hard: listOrFallback(filters.blockHard, base.location_filter?.block_hard),
      always_allow: listOrFallback(filters.alwaysAllow, base.location_filter?.always_allow),
    };
  }

  const selection = job.portalSelection ?? { mode: "all_enabled" };
  if (selection.mode === "selected") {
    const requestedIds = Array.isArray(selection.portalIds)
      ? selection.portalIds.map((id) => String(id).trim()).filter(Boolean)
      : [];
    if (requestedIds.length === 0) {
      throw new Error("PORTAL_SELECTION_EMPTY");
    }
    const availablePortals = Array.isArray(base.tracked_companies) ? base.tracked_companies : [];
    const selected = availablePortals.filter((portal) => {
      if (!portal || typeof portal !== "object") return false;
      if (portal.enabled === false) return false;
      return requestedIds.includes(getStablePortalId(portal));
    });
    if (selected.length === 0) {
      throw new Error("NO_ENABLED_PORTALS");
    }
    base.tracked_companies = selected;
  }

  const tempDir = path.join(root, "data", "tmp");
  // The overlay carries the user's own title and location filters. Owner-only
  // permissions while it lives under data/tmp, the same rule the PII token map
  // follows: another account on a shared machine has no business reading it.
  fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
  const tempPath = path.join(tempDir, `scheduled-${job.id}-${randomUUID()}.yml`);
  fs.writeFileSync(tempPath, yaml.dump(base, { lineWidth: 120, noRefs: true }), { encoding: "utf8", mode: 0o600 });
  return tempPath;
}

function readFullCheckpoint(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, "data", "cache", "ats-full-checkpoint.json"), "utf8"));
  } catch {
    return null;
  }
}

function checkpointCurrentResumable(current) {
  if (current === null) return true;
  if (!current || typeof current !== "object" || Array.isArray(current)) return false;
  if (typeof current.name !== "string") return false;
  if (!Number.isInteger(current.resumeAt) || current.resumeAt < 0) return false;
  if (!Number.isInteger(current.datasetLen) || current.datasetLen < 0) return false;
  if (current.deferred === undefined) return true;
  return Array.isArray(current.deferred)
    && current.deferred.every((index) => Number.isInteger(index) && index >= 0);
}

function hasResumableCheckpointShape(root) {
  const checkpoint = readFullCheckpoint(root);
  if (!checkpoint || checkpoint.version !== 1) return false;
  return checkpointCurrentResumable(checkpoint.current);
}

function parseFullScanResult(stdout) {
  try {
    const result = JSON.parse(stdout);
    if (!result || typeof result !== "object" || Array.isArray(result)) return null;
    return result;
  } catch {
    return null;
  }
}

function stoppedSweepMessage(saved, postingsKept, checkpointAvailable) {
  const count = Number(postingsKept);
  const known = Number.isFinite(count);
  const resume = checkpointAvailable === true ? " The next run continues this sweep." : "";
  if (saved === true && known) {
    return `Sweep stopped before it finished. Saved ${count} matching role${count === 1 ? "" : "s"}.${resume}`;
  }
  if (saved === false && known && count > 0) {
    return `Sweep stopped before it finished. ${count} matching role${count === 1 ? "" : "s"} were not saved.`;
  }
  return `Sweep stopped before it finished.${resume}`;
}

function stoppedSweepResult(startedAt, attempt, saved, postingsKept, checkpointAvailable) {
  const count = Number(postingsKept);
  return {
    state: "failed",
    attempt,
    rolesFound: saved === true && Number.isFinite(count) ? count : 0,
    durationMs: Date.now() - startedAt,
    message: stoppedSweepMessage(saved, postingsKept, checkpointAvailable),
  };
}

function outageStoppedMessage(parsed) {
  const count = Number(parsed.postingsKept);
  const known = Number.isFinite(count);
  const saved = parsed.saved === true;
  let message;
  if (saved && known) {
    message = `Resolver stopped the sweep. Saved ${count} matching role${count === 1 ? "" : "s"}.`;
  } else if (saved !== true && known && count > 0) {
    message = `Resolver stopped the sweep. ${count} matching role${count === 1 ? "" : "s"} were not saved.`;
  } else {
    message = "Resolver stopped the sweep.";
  }
  if (parsed.outageCheckpointWritten === true) {
    message += " The next run continues this sweep.";
  }
  return message;
}

function outageStoppedResult(startedAt, attempt, parsed) {
  const count = Number(parsed.postingsKept);
  return {
    state: "failed",
    attempt,
    rolesFound: parsed.saved === true && Number.isFinite(count) ? count : 0,
    durationMs: Date.now() - startedAt,
    message: outageStoppedMessage(parsed),
  };
}

/*
 * Keep the temporary portal overlay scoped to each retry. A thrown setup or
 * spawn error is retryable just like a non-zero scanner exit, while cleanup
 * still runs before the next attempt. A scanner that ran into the timeout is
 * not retried: the same sweep would hit the same limit, three times over.
 */

/**
 * The scan's time limit: the job's own `scanTimeoutMinutes`, then
 * CAREER_OPS_SCHEDULED_SCAN_TIMEOUT_MINUTES, then 25 minutes.
 */
export function scanTimeoutMs(job, env = process.env) {
  for (const value of [job.scanTimeoutMinutes, env.CAREER_OPS_SCHEDULED_SCAN_TIMEOUT_MINUTES]) {
    if (value === undefined || value === null || String(value).trim() === "") continue;
    const minutes = Number(value);
    if (!Number.isFinite(minutes) || minutes <= 0) continue;
    return Math.min(MAX_SCAN_TIMEOUT_MINUTES, Math.max(MIN_SCAN_TIMEOUT_MINUTES, Math.round(minutes))) * 60_000;
  }
  return SCAN_TIMEOUT_MS;
}


async function resolvePortalCookieHeaderForJob(ownerUsername, job) {
  const mysqlOpts = buildMysqlConnectionOptions(process.env);
  if (!mysqlOpts) return "";
  let conn = null;
  try {
    const { decryptVaultSecret } = await import("../src/lib/portal-vault-crypto.mjs");
    const mysql = (await import("mysql2/promise")).default;
    conn = await mysql.createConnection(mysqlOpts);
    const [rows] = await conn.query(
      `SELECT portal_key, login_url, explore_url, encrypted_storage_state
       FROM co_portal_credentials
       WHERE owner_username = ?
         AND enabled = 1
         AND encrypted_storage_state IS NOT NULL
         AND encrypted_storage_state <> ''
       ORDER BY updated_at DESC`,
      [String(ownerUsername || "default")],
    );
    const list = Array.isArray(rows) ? rows : [];
    const jobPortalKey = String(job?.portalKey || job?.filters?.portalKey || "").trim().toLowerCase();
    if (!jobPortalKey) return "";
    const match = list.find((r) => String(r.portal_key || "").trim().toLowerCase() === jobPortalKey);
    if (!match || !match.encrypted_storage_state) return "";
    const rawState = decryptVaultSecret(String(match.encrypted_storage_state), process.env);
    const parsed = JSON.parse(rawState || "{}");
    const cookies = Array.isArray(parsed?.cookies) ? parsed.cookies : [];
    return cookies
      .filter((c) => c && c.name && c.value !== undefined)
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
  } catch {
    return "";
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

export function executeJob(root, job, options = {}) {
  const spawnFn = options.spawnFn || spawnSync;
  const timeoutMs = scanTimeoutMs(job, options.env || process.env);
  const startedAt = Date.now();
  const historyPath = path.join(root, "data", "scan-history.tsv");
  const historyStartBytes = fs.existsSync(historyPath) ? fs.statSync(historyPath).size : 0;
  let lastError = "Scan failed";
  let finalAttempt = MAX_ATTEMPTS;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let tempPortals = null;
    const tempBreakdown = path.join(os.tmpdir(), `co-scan-bd-${startedAt}-${attempt}-${randomUUID().slice(0, 8)}.jsonl`);
    try {
      tempPortals = writeJobPortals(root, job);
      const command = buildScanCommand(job);
      const args = [...command.args];
      if (command.script === "scan-ats-full.mjs" && hasResumableCheckpointShape(root)) args.push("--resume-if-compatible");
      const scanRunId = `${startedAt}-${attempt}-${randomUUID()}`;
      const result = spawnFn(
        process.execPath,
        [command.script, ...args],
        {
          cwd: CODE_ROOT,
          env: {
            ...process.env,
            CAREER_OPS_ROOT: root,
            CAREER_OPS_PORTALS: tempPortals,
            CAREER_OPS_BREAKDOWN_OUT: tempBreakdown,
            // The scanner stamps this on partialSave. A timeout drops stdout,
            // and a fallback checkpoint write keeps the previous savedAt, so
            // the timestamp cannot say which attempt saved the roles.
            CAREER_OPS_SCAN_RUN: scanRunId,
            ...(options.portalCookieHeader ? { CAREER_OPS_PORTAL_COOKIE_HEADER: String(options.portalCookieHeader) } : {}),
            // The scanner runs with cwd = the checkout; a relative override is
            // resolved here, the way the web resolves it, so both read one file.
            ...(process.env.CAREER_OPS_PROFILE?.trim() ? { CAREER_OPS_PROFILE: getProfilePath(root) } : {}),
          },
          encoding: "utf8",
          timeout: timeoutMs,
          maxBuffer: MAX_OUTPUT_BYTES,
          windowsHide: true,
        },
      );

      if (result.status === 0) {
        const engine = job.engine || "full";
        if (engine === "full") {
          const parsed = parseFullScanResult(result.stdout || "");
          if (parsed?.stoppedByOutage === true) {
            return outageStoppedResult(startedAt, attempt, parsed);
          }
          if (parsed && parsed.stoppedEarly !== true) {
            const rolesFound = extractRolesFound(engine, result.stdout || "");
            return {
              state: "success",
              attempt,
              rolesFound,
              durationMs: Date.now() - startedAt,
              message: `Scan finished with ${rolesFound} matching role${rolesFound === 1 ? "" : "s"}.`,
            };
          }
          if (parsed?.stoppedEarly === true) {
            return stoppedSweepResult(startedAt, attempt, parsed.saved, parsed.postingsKept, parsed.checkpointAvailable === true);
          }
          // spawnSync with a timeout drops the handler's stdout and still reports status 0.
          // partialSave counts only when this attempt stamped it. An older
          // count stays in the checkpoint and is not reported as this run's.
          if (result.error?.code === "ETIMEDOUT") {
            const checkpoint = readFullCheckpoint(root);
            const partial = checkpoint?.partialSave;
            const thisRun = partial?.runId === scanRunId;
            const available = Boolean(checkpoint?.current) && hasResumableCheckpointShape(root);
            return stoppedSweepResult(
              startedAt,
              attempt,
              thisRun ? partial.saved : undefined,
              thisRun ? partial.postingsKept : undefined,
              available,
            );
          }
          return {
            state: "failed",
            attempt,
            rolesFound: 0,
            durationMs: Date.now() - startedAt,
            message: "Scanner exited 0 without a readable result.",
          };
        }
        const rolesFound = extractRolesFound(engine, result.stdout || "");
        const batchStats = readLatestScanRunMetrics(root, startedAt);
        const jsonlBreakdown = readBreakdownJsonlFile(tempBreakdown);
        const breakdownData = jsonlBreakdown.rows.length > 0
          ? jsonlBreakdown
          : readFullRunBreakdownFromHistory(root, historyStartBytes);
        const breakdownRunId = `run_${startedAt}`;
        const scannedPortals = readSelectedPortalNames(root, job);
        const defaultPortalKey = scannedPortals.length === 1 ? scannedPortals[0] : (job?.name || job?.id || "");
        const addedBreakdownJobs = rolesFound > 0 && breakdownData.rows.length > 0
          ? breakdownData.rows
              .filter((r) => r.status === "added" && r.url)
              .slice(-Math.min(25, rolesFound))
              .map((r) => {
                const raw = r.rawOffer && typeof r.rawOffer === "object" ? r.rawOffer : {};
                const { source: rawSource, ...rawRest } = raw;
                const resolvedCompany = String([raw.company, r.company, raw.portalName, defaultPortalKey].find((c) => !isGenericPortalSource(c)) || UNCATEGORIZED_COMPANY).trim();
                const portalCandidates = [raw.portalName, r.portal, raw.portal, raw.portalUrl, defaultPortalKey, rawSource, raw.site, resolvedCompany];
                const jobPortalKey = String(portalCandidates.find((c) => !isGenericPortalSource(c)) || UNCATEGORIZED_COMPANY).trim();
                const resolvedSource = !isGenericPortalSource(rawSource) ? String(rawSource).trim() : jobPortalKey;
                const resolvedApplyUrl = String(raw.applyUrl || raw.apply_url || raw?._custom?.apply_url || r.url).trim();
                return {
                  ...rawRest,
                  title: r.title || raw.title || "",
                  url: r.url || raw.url || "",
                  applyUrl: resolvedApplyUrl || r.url,
                  source: resolvedSource,
                  company: resolvedCompany,
                  ...(r.location || raw.location ? { location: r.location || raw.location } : {}),
                  portal: jobPortalKey,
                  portalKey: jobPortalKey,
                  jobHash: computeScheduledJobHash({ company: resolvedCompany, title: r.title || raw.title, url: r.url || raw.url }),
                };
              })
          : [];
        // Snapshots persisted asynchronously in runOnce() via 3-tier MySQL + U3 + local
        const matchedJobs = addedBreakdownJobs.length > 0
          ? addedBreakdownJobs
          : (rolesFound > 0 ? readLatestPipelineOffers(root, rolesFound, defaultPortalKey) : []);
        return {
          state: "success",
          attempt,
          rolesFound,
          durationMs: Date.now() - startedAt,
          message: formatConciseBreakdownSummary(rolesFound, batchStats, breakdownData.companyCounts),
          ...(breakdownData.rows.length > 0 ? { breakdownRunId, breakdownCount: breakdownData.rows.length, _breakdownRows: breakdownData.rows } : {}),
          ...(batchStats ? { batchStats } : {}),
          ...(scannedPortals.length > 0 ? { scannedPortals } : {}),
          ...(matchedJobs.length > 0 ? { matchedJobs } : {}),
        };
      }
      lastError = scanFailureMessage(result, { timeoutMs });
      if (result.error?.code === "ETIMEDOUT") {
        finalAttempt = attempt;
        break;
      }
    } catch (error) {
      lastError = scanFailureMessage({ error });
    } finally {
      try {
        if (tempBreakdown && fs.existsSync(tempBreakdown)) fs.rmSync(tempBreakdown, { force: true });
      } catch {
      }
      if (tempPortals) {
        try {
          fs.rmSync(tempPortals, { force: true });
        } catch {
          // Temporary filter cleanup is best effort.
        }
      }
    }
  }

  return {
    state: "failed",
    attempt: finalAttempt,
    rolesFound: 0,
    durationMs: Date.now() - startedAt,
    message: lastError,
  };
}

export async function recordCompletion(storePath, claim, result, inMemoryStore = null) {
  const at = nowIso();
  const apply = (store) => {
    const job = claim.job;
    const queueItem = claim.queueId && store.queue.find((item) => item.id === claim.queueId && item.claimToken === claim.claimToken);
    // A stale worker may finish after another worker reclaimed the item. Its
    // result must not overwrite the newer claim's run or job metadata.
    if (claim.queueId && !queueItem) return;
    const current = store.jobs.find((item) => item.id === job.id);
    if (current) {
      current.lastRunAt = at;
      current.rolesFoundCount = result.rolesFound;
      current.updatedAt = at;
      if (result.state === "failed") current.lastError = result.message;
      else delete current.lastError;
    }

    const run = store.runs.find((item) => item.id === claim.runId && item.jobId === job.id);
    const runPayload = {
      at,
      durationMs: result.durationMs,
      state: result.state,
      attempt: result.attempt,
      message: result.message,
      rolesFound: result.rolesFound,
      engine: job.engine || "full",
      ...(result.batchStats ? { batchStats: result.batchStats } : {}),
      ...(result.breakdownRunId ? { breakdownRunId: result.breakdownRunId, breakdownCount: result.breakdownCount || 0 } : {}),
      ...(Array.isArray(result.scannedPortals) ? { scannedPortals: result.scannedPortals } : {}),
      ...(Array.isArray(result.matchedJobs) ? { matchedJobs: result.matchedJobs } : {}),
      ...(result.webhookStats ? { webhookStats: result.webhookStats } : {}),
    };
    if (run) Object.assign(run, runPayload);
    else store.runs.unshift({ id: claim.runId || randomUUID(), jobId: job.id, ...runPayload });
    store.queue = store.queue.filter((item) => !(item.id === claim.queueId && item.claimToken === claim.claimToken));
    if (store.runs.length > MAX_RUNS) store.runs = store.runs.slice(0, MAX_RUNS);
  };
  if (inMemoryStore) apply(inMemoryStore);
  else await withScheduledStore(storePath, apply);
}

async function takeDueJob(storePath) {
  return withScheduledStore(storePath, (store) => {
    enqueueDueJobs(store);
    return claimDueJob(store);
  });
}

function requestedJobId(args) {
  const index = args.indexOf("--job");
  return index >= 0 ? args[index + 1] || null : null;
}

/**
 * Stamp `<store>.tick`, the last-check time the Scheduled scans page shows.
 * The install scripts' cron and launchd lines touch it too; a scheduler that
 * calls the runner directly gets it from here.
 */
export function touchTick(storePath, now = new Date()) {
  const tick = `${storePath}.tick`;
  try {
    fs.mkdirSync(path.dirname(tick), { recursive: true });
    fs.closeSync(fs.openSync(tick, "a"));
    fs.utimesSync(tick, now, now);
  } catch (error) {
    process.stderr.write(`scheduler tick: ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

function readSchedulerPolicy(rootDir) {
  try {
    const cfgPath = path.join(rootDir, ".career-ops-web", "server-control-config.json");
    if (!fs.existsSync(cfgPath)) return { globalPaused: false, disabledJobIds: [] };
    const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    return {
      globalPaused: parsed?.schedulerPolicy?.globalPaused === true,
      disabledJobIds: Array.isArray(parsed?.schedulerPolicy?.disabledJobIds)
        ? parsed.schedulerPolicy.disabledJobIds.map(String)
        : [],
    };
  } catch {
    return { globalPaused: false, disabledJobIds: [] };
  }
}

async function main() {
  const root = getCareerOpsRoot();
  const args = process.argv.slice(2);
  const manualJobId = requestedJobId(args);
  const policy = readSchedulerPolicy(root);
  if (policy.globalPaused && !manualJobId) {
    process.stderr.write("[scheduler] paused by server-control policy\n");
    return { status: "paused" };
  }
  if (manualJobId && policy.disabledJobIds.includes(manualJobId)) {
    process.stderr.write(`[scheduler] job ${manualJobId} disabled by server-control policy\n`);
    return;
  }
  const storePath = scheduledStorePath(root);
  const runnerResource = runnerResourcePath(storePath);
  // A start from the page's "Check due jobs now" is not the outside scheduler
  // checking in, so it must not refresh the heartbeat the page reports.
  if (!manualJobId && !args.includes("--interactive")) touchTick(storePath);

  return withResourceLock(
    runnerResource,
    async () => {
      // The inbox belongs to the 15-minute worker. Running one job by hand does not drain it.
      // The poll shares this lock so two workers cannot plan the same alert.
      if (!manualJobId) {
        try {
          await pollLinkedInInbox(root, {
            log: (line) => process.stderr.write(`${line}\n`),
          });
        } catch (error) {
          process.stderr.write(`linkedin inbox: ${error instanceof Error ? error.message : String(error)}\n`);
        }
      }
      let claim;
      if (manualJobId) {
        if (!isSafeScheduledId(manualJobId)) throw new Error("Invalid scheduled job identifier.");
        claim = await withScheduledStore(storePath, (store) => {
          const job = store.jobs.find((item) => item.id === manualJobId && item.status !== "deleted");
          if (!job) throw new Error("Scheduled job not found.");
          const manualClaim = claimManualJob(store, manualJobId);
          if (!manualClaim) throw new Error("Scheduled job is already running.");
          return manualClaim;
        });
      } else {
        claim = await takeDueJob(storePath);
      }

      if (!claim) return { status: "idle" };

      const runUsername = claim.job?.ownerUsername || claim.job?.username || process.env.CAREER_OPS_USER || (String(root || "").match(/[/\\]users[/\\]([a-z0-9_-]+)[/\\]?$/i)?.[1]) || "default";
      await hydrateScanHistoryAndPipelineBeforeScan(root, runUsername);
      const portalCookieHeader = await resolvePortalCookieHeaderForJob(runUsername, claim.job);
      const result = executeJob(root, claim.job, { portalCookieHeader });
      await syncScanHistoryAndPipelineToMysql(root, runUsername);
      if (Array.isArray(result?.matchedJobs) && result.matchedJobs.length > 0) {
        await persistOfferSnapshots(root, runUsername, result.matchedJobs);
      }
      if (Array.isArray(result?._breakdownRows) && result._breakdownRows.length > 0 && result.breakdownRunId) {
        const persisted = await persistRunBreakdownRows({
          root,
          username: runUsername,
          jobId: claim.job.id,
          runId: result.breakdownRunId,
          rows: result._breakdownRows,
        });
        result.breakdownCount = persisted.savedCount;
        delete result._breakdownRows;
      }
      let webhookCfg = claim.job?.notifications?.webhook;
      if (webhookCfg?.enabled && webhookCfg.profileId) {
        try {
          const profileId = String(webhookCfg.profileId);
          let resolvedProfile = null;
          // Try MySQL SOT first (use shared connection options for timezone: "Z" and SSL CA)
          const webhookMysqlOpts = buildMysqlConnectionOptions(process.env);
          if (webhookMysqlOpts && process.env.CAREER_OPS_STORAGE !== "file") {
            try {
              const mysql = await import("mysql2/promise");
              let conn;
              try {
                conn = await mysql.createConnection(webhookMysqlOpts);
              } catch (connErr) {
                if (!webhookMysqlOpts.ssl && connErr?.code === "ER_SECURE_TRANSPORT_REQUIRED") {
                  conn = await mysql.createConnection({ ...webhookMysqlOpts, ssl: { rejectUnauthorized: false } });
                } else {
                  throw connErr;
                }
              }
              try {
                const [rows] = await conn.execute(
                  "SELECT * FROM co_webhook_profiles WHERE id = ? LIMIT 1",
                  [profileId],
                );
                if (Array.isArray(rows) && rows[0]) {
                  const r = rows[0];
                  resolvedProfile = {
                    callbackUrl: String(r.callback_url || ""),
                    callbackTokenEncrypted: r.callback_token_encrypted ? String(r.callback_token_encrypted) : undefined,
                    deliveryMode: r.delivery_mode === "per_job" ? "per_job" : "per_run",
                    matchPolicy: r.match_policy === "all_matches" ? "all_matches" : "new_only",
                    notifyOnEmpty: Boolean(r.notify_on_empty),
                    transform: r.transform_json ? (typeof r.transform_json === "string" ? JSON.parse(r.transform_json) : r.transform_json) : undefined,
                  };
                }
              } finally {
                await conn.end();
              }
            } catch (mysqlErr) {
              process.stderr.write(`scheduled-scan webhook profile mysql lookup failed: ${mysqlErr instanceof Error ? mysqlErr.message : String(mysqlErr)}\n`);
            }
          }
          // Fallback to local snapshot
          if (!resolvedProfile) {
            const snapPath = path.join(root, ".career-ops-web", "webhook-profiles.json");
            if (fs.existsSync(snapPath)) {
              const snap = JSON.parse(fs.readFileSync(snapPath, "utf8"));
              const found = Array.isArray(snap?.profiles) ? snap.profiles.find((p) => p && p.id === profileId) : null;
              if (found) resolvedProfile = found;
            }
          }
          if (resolvedProfile) {
            webhookCfg = {
              ...webhookCfg,
              callbackUrl: resolvedProfile.callbackUrl || webhookCfg.callbackUrl,
              callbackTokenEncrypted: resolvedProfile.callbackTokenEncrypted || webhookCfg.callbackTokenEncrypted,
              deliveryMode: resolvedProfile.deliveryMode || webhookCfg.deliveryMode,
              matchPolicy: resolvedProfile.matchPolicy || webhookCfg.matchPolicy,
              notifyOnEmpty: resolvedProfile.notifyOnEmpty ?? webhookCfg.notifyOnEmpty,
              transform: resolvedProfile.transform || webhookCfg.transform,
            };
          }
        } catch {
        }
      }
      const codeRoot = path.resolve(import.meta.dirname, "..", "..");
      const runId = String(claim.runId || claim.run?.id || `run_${Date.now()}`);
      const logHandlers = buildWebhookLogHandlers(codeRoot, {
        jobId: claim.job.id,
        runId,
      });
      if (webhookCfg?.enabled && !webhookCfg.callbackUrl) {
        const skipReason = webhookCfg.profileId ? "PROFILE_NOT_FOUND_OR_MISSING_CALLBACK_URL" : "MISSING_CALLBACK_URL";
        result.webhookStats = { eventsCreated: 0, eventsDelivered: 0, eventsFailed: 0, eventsPending: 0, skipReason };
        logHandlers.onError({
          eventId: `skip:${claim.job.id}:${Date.now()}`,
          operation: "resolve_webhook_profile",
          errorCode: skipReason,
          status: 0,
          attempt: 1,
          path: "",
          message: `Webhook enabled for job ${claim.job.id} but callbackUrl could not be resolved (profileId=${webhookCfg.profileId || "none"}).`,
          severity: "warning",
        });
      } else if (webhookCfg?.enabled && webhookCfg.callbackUrl) {
        try {
          const { pathToFileURL } = await import("node:url");
          const pb = await import(pathToFileURL(path.join(codeRoot, "lib", "webhooks", "webhook-payload-builder.mjs")).href);
          const pm = await import(pathToFileURL(path.join(codeRoot, "lib", "webhooks", "webhook-payload-mapper.mjs")).href);
          // Load standard app env files (.env / .env.local) so CAREER_OPS_VAULT_KEY / CAREER_OPS_WEBHOOK_SECRET are available outside Next.js.
          for (const envPath of [
            path.join(codeRoot, ".env"),
            path.join(codeRoot, ".env.local"),
            path.join(codeRoot, "web", ".env"),
            path.join(codeRoot, "web", ".env.local"),
          ]) {
            try {
              if (!fs.existsSync(envPath)) continue;
              for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
                const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)\s*$/);
                if (m && !process.env[m[1]]) {
                  process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
                }
              }
            } catch {
              // ignore unreadable optional env file
            }
          }
          const wd = await import(pathToFileURL(path.join(codeRoot, "lib", "webhooks", "webhook-delivery.mjs")).href);
          const plainToken = webhookCfg.callbackTokenEncrypted
            ? wd.decryptCallbackToken(String(webhookCfg.callbackTokenEncrypted))
            : "";
          if (webhookCfg.callbackTokenEncrypted && !plainToken) {
            const decryptMsg = "Failed to decrypt webhook callbackTokenEncrypted (missing or mismatched CAREER_OPS_WEBHOOK_SECRET / CAREER_OPS_VAULT_KEY). Aborting webhook POST.";
            logHandlers.onError({
              eventId: `token-decrypt:${claim.job.id}:${runId}`,
              operation: "decrypt_callback_token",
              errorCode: "WEBHOOK_TOKEN_DECRYPT_FAILED",
              status: 0,
              attempt: 1,
              path: String(webhookCfg.callbackUrl || "").split("?")[0],
              message: decryptMsg,
              severity: "error",
            });
            result.webhookStats = {
              eventsCreated: 1,
              eventsDelivered: 0,
              eventsFailed: 1,
              eventsPending: 0,
              lastError: "WEBHOOK_TOKEN_DECRYPT_FAILED",
            };
            await recordCompletion(storePath, claim, result);
            if (result.state === "failed") throw new Error(result.message);
            return { status: "success", jobId: claim.job.id, ...result };
          }

          let events = [];
          if (result.state === "failed") {
            const eventId = pb.buildEventId({
              jobId: claim.job.id,
              runId,
              eventType: "automation_error",
              chunkIndex: 0,
            });
            events = [
              {
                eventId,
                eventType: "automation_error",
                chunkIndex: 0,
                payload: {
                  event: "automation_error",
                  eventId,
                  jobId: claim.job.id,
                  runId,
                  portalKey: String(claim.job?.name || claim.job?.id || "scheduled-scan"),
                  errorType: "SCHEDULED_SCAN_FAILED",
                  message: String(result.message || "Scheduled scan failed").slice(0, 400),
                },
              },
            ];
          } else {
            events = pb.buildScheduledScanWebhookEvents({
              jobId: claim.job.id,
              runId,
              webhookConfig: webhookCfg,
              summary: {
                portalsScanned: Array.isArray(result.scannedPortals) ? result.scannedPortals.length : 0,
                jobsFound: Number(result.batchStats?.found ?? result.rolesFound ?? 0),
                jobsMatched: Number(result.rolesFound || 0),
                jobsInserted: Number(result.batchStats?.newAdded ?? result.rolesFound ?? 0),
                duplicatesSkipped: Number(result.batchStats?.dupes ?? 0),
              },
              jobs: pm.mapWebhookJobs(Array.isArray(result.matchedJobs) ? result.matchedJobs : [], webhookCfg.transform),
            });
          }

          let delivered = 0;
          let failed = 0;
          let lastError = "";
          for (const ev of events) {
            const cbRes = await wd.deliverWebhookWithPolicy({
              callbackUrl: webhookCfg.callbackUrl,
              callbackToken: plainToken || undefined,
              event: ev,
              attempt: 1,
              onTraffic: logHandlers.onTraffic,
              onError: logHandlers.onError,
            });
            if (cbRes.ok) {
              delivered += 1;
            } else {
              failed += 1;
              lastError = String(cbRes.error || `HTTP ${cbRes.status || 0}`).slice(0, 300);
            }
          }
          const zeroReason = events.length === 0
            ? ((Array.isArray(result.matchedJobs) ? result.matchedJobs.length : 0) === 0
                ? (result.rolesFound > 0 ? "MATCHED_JOBS_EMPTY" : "NO_NEW_MATCHES_NOTIFY_ON_EMPTY_FALSE")
                : "NO_EVENTS_BUILT")
            : "";
          result.webhookStats = {
            eventsCreated: events.length,
            eventsDelivered: delivered,
            eventsFailed: failed,
            eventsPending: 0,
            ...(zeroReason ? { skipReason: zeroReason } : {}),
            ...(lastError ? { lastError } : {}),
          };
        } catch (whErr) {
          const msg = whErr instanceof Error ? whErr.message : String(whErr);
          result.webhookStats = {
            eventsCreated: 0,
            eventsDelivered: 0,
            eventsFailed: 1,
            eventsPending: 0,
            lastError: msg.slice(0, 300),
          };
          logHandlers.onError({
            eventId: `exception:${claim.job.id}:${runId}`,
            operation: "scheduled_scan_webhook_dispatch",
            errorCode: "WEBHOOK_DISPATCH_EXCEPTION",
            status: 0,
            attempt: 1,
            path: String(webhookCfg.callbackUrl || "").split("?")[0],
            message: msg,
            severity: "error",
          });
          process.stderr.write(`scheduled-scan webhook error: ${msg}\n`);
        }
      }
      if (
        result.state === "success" &&
        (Number(result.batchStats?.errors || 0) > 0 || Number(result.batchStats?.boardsFailed || 0) > 0)
      ) {
        const bsErrors = Number(result.batchStats?.errors || 0);
        const bsBoardsFailed = Number(result.batchStats?.boardsFailed || 0);
        logHandlers.onError({
          eventId: `partial:${claim.job.id}:${runId}`,
          operation: "scheduled_scan_partial_error",
          errorCode: "SCHEDULED_SCAN_PARTIAL_ERRORS",
          status: 207,
          attempt: Number(result.attempt || 1),
          path: `/jobs/${claim.job.id}`,
          message: `Scheduled scan partial error (errors=${bsErrors}, boardsFailed=${bsBoardsFailed}): ${String(result.message || "").slice(0, 300)}`,
          severity: "error",
        });
      }
      await recordCompletion(storePath, claim, result);
      if (result.state === "failed") throw new Error(result.message);
      return { status: "success", jobId: claim.job.id, ...result };
    },
    { timeoutMs: 1_000, staleMs: SCAN_TIMEOUT_MS * MAX_ATTEMPTS + 60_000 },
  );
}

function decryptSchedulerVaultSecret(encoded) {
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

function resolveActivePrimaryMysqlOptions(root) {
  const cfgPath = path.join(root, ".career-ops-web", "server-control-config.json");
  if (fs.existsSync(cfgPath)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      const activeId = typeof cfg?.activePrimaryDatabaseId === "string" ? cfg.activePrimaryDatabaseId.trim() : "";
      const dbs = Array.isArray(cfg?.databases) ? cfg.databases : [];
      const activeProfile = activeId
        ? dbs.find((d) => d && d.id === activeId && d.engine === "mysql" && d.enabled !== false && d.host && d.database && d.username)
        : null;
      if (activeProfile) {
        const decryptedPw = decryptSchedulerVaultSecret(activeProfile.secretEnc);
        if (decryptedPw || !activeProfile.secretEnc) {
          const sslMode = activeProfile.sslMode || "required";
          const caPem = activeProfile.caCertPemEnc ? decryptSchedulerVaultSecret(activeProfile.caCertPemEnc).trim() : "";
          const ssl =
            sslMode === "disabled"
              ? undefined
              : sslMode === "verify_ca" || sslMode === "verify_identity"
                ? { rejectUnauthorized: true, ...(caPem ? { ca: caPem } : {}) }
                : { rejectUnauthorized: false };
          return {
            host: activeProfile.host,
            port: Number(activeProfile.port || 3306),
            user: activeProfile.username,
            password: decryptedPw,
            database: activeProfile.database,
            connectTimeout: 5000,
            timezone: "Z",
            ...(ssl ? { ssl } : {}),
          };
        }
      }
    } catch {
      // Fall back to .env.mysql options below.
    }
  }
  return buildMysqlConnectionOptions(process.env);
}

async function writeSchedulerHeartbeat(status, lastError = null, root = getCareerOpsRoot()) {
  if (process.env.CAREER_OPS_STORAGE === "file") return;
  loadMysqlEnvFromDisk(root);
  const opts = resolveActivePrimaryMysqlOptions(root);
  if (!opts || !opts.host || !opts.user || !opts.database) {
    process.stderr.write("[scheduler] heartbeat skipped: no active primary MySQL config\n");
    return;
  }
  let conn;
  try {
    const mysql = await import("mysql2/promise");
    const osMod = await import("node:os");
    try {
      conn = await mysql.createConnection({ ...opts, connectTimeout: 5000 });
    } catch (connErr) {
      if (!opts.ssl && connErr?.code === "ER_SECURE_TRANSPORT_REQUIRED") {
        conn = await mysql.createConnection({ ...opts, connectTimeout: 5000, ssl: { rejectUnauthorized: false } });
      } else {
        throw connErr;
      }
    }
    await conn.query(
      "CREATE TABLE IF NOT EXISTS co_scheduler_heartbeat (worker_host VARCHAR(160) PRIMARY KEY, last_tick_at BIGINT NOT NULL, last_tick_iso VARCHAR(40) NOT NULL, status VARCHAR(32) NOT NULL, last_error TEXT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
    );
    const now = Date.now();
    await conn.query(
      "INSERT INTO co_scheduler_heartbeat (worker_host, last_tick_at, last_tick_iso, status, last_error) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE last_tick_at = VALUES(last_tick_at), last_tick_iso = VALUES(last_tick_iso), status = VALUES(status), last_error = VALUES(last_error)",
      [osMod.hostname().slice(0, 160), now, new Date(now).toISOString(), status, lastError ? String(lastError).slice(0, 500) : null],
    );
  } catch (err) {
    const detail = err?.code || (err instanceof Error ? err.message : String(err));
    process.stderr.write(`[scheduler] heartbeat write failed: ${String(detail).slice(0, 200)}\n`);
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
}

if (isMainModule(import.meta.url)) {
  main()
    .then(async (result) => {
      const hbStatus = result?.status === "paused" ? "paused" : "ok";
      await writeSchedulerHeartbeat(hbStatus, null);
      process.stdout.write(`${JSON.stringify(result)}\n`);
    })
    .catch(async (error) => {
      const msg = error instanceof Error ? error.message : String(error);
      await writeSchedulerHeartbeat("error", msg);
      process.stderr.write(`${msg}\n`);
      process.exitCode = 1;
    });
}
