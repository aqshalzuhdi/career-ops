
const UNCATEGORIZED_COMPANY = "Company Uncategorized";

function isGenericPortalLabel(value) {
  const s = String(value || "").trim().toLowerCase();
  return !s || /^(generic([_-]web([_-]api)?)?|scheduled([_-]?\s*scans?)?|unknown|default|career-ops|local-parser|.+-api)$/i.test(s);
}

function resolveCleanCompany(jobCompany, credDisplayName) {
  if (!isGenericPortalLabel(jobCompany)) return String(jobCompany).trim();
  if (!isGenericPortalLabel(credDisplayName)) return String(credDisplayName).trim();
  return UNCATEGORIZED_COMPANY;
}

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  classifyPortalError,
  computeJobHash,
  decryptVaultSecret,
  sanitizeMockFixture,
  validateExtractedJobs,
  validateSafeExternalUrl,
} from "../src/lib/portal-vault-crypto.mjs";
import {
  computeJobRelevanceScore,
  DEFAULT_MIN_SCORE_FIVE,
  detectPortalAdapter,
  normalizeScoreToFive,
  parseAdapterResponse,
} from "./portal-adapters.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUILD_LOCK_PATH = process.env.CAREER_OPS_BUILD_LOCK || "/tmp/co-sync.building";
const WORKER_LOCK_PATH = process.env.CAREER_OPS_EXPLORER_LOCK || "/tmp/co-portal-explorer.lock";
const STALE_LOCK_MS = 15 * 60 * 1000;
const MIN_INTERVAL_MINUTES = 15;
const MAX_INTERVAL_MINUTES = 10080;
const DEFAULT_INTERVAL_MINUTES = 360;

export function clampExploreInterval(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_INTERVAL_MINUTES;
  return Math.max(MIN_INTERVAL_MINUTES, Math.min(MAX_INTERVAL_MINUTES, Math.round(n)));
}

export function isBuildLockActive(lockPath = BUILD_LOCK_PATH) {
  try {
    return fs.existsSync(lockPath);
  } catch {
    return false;
  }
}

function acquireWorkerLock(lockPath = WORKER_LOCK_PATH) {
  try {
    if (fs.existsSync(lockPath)) {
      const stat = fs.statSync(lockPath);
      if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
        fs.unlinkSync(lockPath);
      } else {
        return false;
      }
    }
    fs.writeFileSync(lockPath, String(process.pid), { flag: "wx", encoding: "utf8" });
    return true;
  } catch {
    return false;
  }
}

function releaseWorkerLock(lockPath = WORKER_LOCK_PATH) {
  try {
    if (fs.existsSync(lockPath)) fs.unlinkSync(lockPath);
  } catch {
  }
}

function loadEnvFileIfPresent(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function loadRuntimeEnv() {
  const repoRoot = path.resolve(__dirname, "../..");
  loadEnvFileIfPresent(path.join(repoRoot, ".env"));
  loadEnvFileIfPresent(path.join(repoRoot, ".env.mysql"));
  loadEnvFileIfPresent(path.join(repoRoot, "web/.env.local"));
}

function buildPoolOptions() {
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

  const opts = {
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: 2,
    connectTimeout: 10_000,
    timezone: "Z",
  };
  const caPath = (process.env.MYSQL_SSL_CA || "").trim();
  if (caPath && fs.existsSync(caPath)) {
    opts.ssl = { ca: fs.readFileSync(caPath, "utf8"), rejectUnauthorized: true };
  } else if (sslMode === "REQUIRED" || sslMode === "TRUE" || sslMode === "1") {
    opts.ssl = { rejectUnauthorized: false };
  } else if (sslMode === "VERIFY_CA" || sslMode === "VERIFY_IDENTITY") {
    opts.ssl = { rejectUnauthorized: true };
  }
  return opts;
}

function redactText(input) {
  return String(input || "")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED]")
    .replace(/(cops_(?:tok|sid)_[A-Za-z0-9_-]+)/gi, "[REDACTED_TOKEN]")
    .replace(/(sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{12,})/g, "[REDACTED_KEY]")
    .replace(/(cookie["']?\s*[:=]\s*["']?)[^"'\s,;]+/gi, "$1[REDACTED]");
}

function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function safeDecryptOptional(ciphertext) {
  if (!ciphertext) return "";
  try {
    return decryptVaultSecret(ciphertext);
  } catch {
    return "";
  }
}

function getByPath(obj, pathStr) {
  if (!pathStr) return obj;
  const parts = String(pathStr).split(".").map((p) => p.trim()).filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = cur[part];
  }
  return cur;
}

function allowPrivateUrls() {
  return process.env.CAREER_OPS_ALLOW_PRIVATE_WEBHOOKS === "1";
}

async function logTraffic(pool, { username, method = "POST", pathName, status = 200, detail, durationMs = null }) {
  try {
    await pool.execute(
      `INSERT INTO co_traffic_logs (ts, request_id, username, ip, category, method, path, status, detail, duration_ms, user_agent, auth_type)
       VALUES (?, ?, ?, 'cron', 'PORTAL_EXPLORER_WORKER', ?, ?, ?, ?, ?, 'portal-explorer-worker/0.131.0', 'session')`,
      [
        new Date().toISOString(),
        `wrk_${crypto.randomBytes(6).toString("hex")}`,
        String(username || "system").slice(0, 64),
        method,
        String(pathName || "/worker/portal-explorer").slice(0, 300),
        Number(status || 200),
        redactText(detail).slice(0, 300),
        durationMs,
      ],
    );
  } catch {
  }
}

async function logErrorTrace(pool, { username, source, pathName, status = 500, error, context = {} }) {
  const errObj = error instanceof Error ? error : new Error(String(error || "Unknown worker error"));
  try {
    await pool.execute(
      `INSERT INTO co_error_logs (ts, request_id, username, ip, source, method, path, status, error_name, error_message, stack_trace, context_json)
       VALUES (?, ?, ?, 'cron', ?, 'POST', ?, ?, ?, ?, ?, ?)`,
      [
        new Date().toISOString(),
        `wrk_${crypto.randomBytes(6).toString("hex")}`,
        String(username || "system").slice(0, 64),
        String(source || "portal-explorer-worker").slice(0, 32),
        String(pathName || "/worker/portal-explorer").slice(0, 300),
        Number(status || 500),
        String(errObj.name || "Error").slice(0, 120),
        redactText(errObj.message).slice(0, 1000),
        redactText(errObj.stack || "").slice(0, 4000),
        redactText(JSON.stringify(context)).slice(0, 4000),
      ],
    );
  } catch {
  }
}

async function loadBackofficeConfig(pool, owner) {
  try {
    const [rows] = await pool.query(
      `SELECT callback_url, callback_token_encrypted
       FROM co_webhook_profiles
       WHERE username = ? AND is_active = 1
       ORDER BY updated_at DESC
       LIMIT 1`,
      [owner],
    );
    if (!Array.isArray(rows) || rows.length === 0) return { enabled: false };
    const r = rows[0];
    const webhookUrl = String(r.callback_url || "").trim();
    if (!webhookUrl) return { enabled: false };
    let baseUrl = "";
    try {
      baseUrl = new URL(webhookUrl).origin;
    } catch {
      baseUrl = "";
    }
    return {
      enabled: true,
      baseUrl,
      checkEndpoint: "/job-application/exists",
      webhookUrl,
      apiToken: "",
      callbackToken: safeDecryptOptional(r.callback_token_encrypted),
    };
  } catch {
    return { enabled: false };
  }
}

async function dispatchWebhook(pool, owner, cfg, event, payload) {
  if (!cfg.enabled || !cfg.webhookUrl) return { sent: false, skipped: true };
  const check = validateSafeExternalUrl(cfg.webhookUrl, { allowPrivate: allowPrivateUrls() });
  if (!check.ok) return { sent: false, error: check.error };

  const headers = { "content-type": "application/json" };
  if (cfg.apiToken) headers.authorization = `Bearer ${cfg.apiToken}`;
  if (cfg.callbackToken) headers["x-callback-token"] = cfg.callbackToken;

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(check.url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        event,
        source: "career-ops-worker",
        ownerUsername: owner,
        timestamp: new Date().toISOString(),
        callbackToken: cfg.callbackToken || undefined,
        data: payload,
      }),
      signal: controller.signal,
    });
    await logTraffic(pool, {
      username: owner,
      pathName: `webhook:${event}`,
      status: res.status,
      detail: `worker webhook event=${event} ok=${res.ok}`,
      durationMs: Date.now() - startedAt,
    });
    if (!res.ok) {
      await logErrorTrace(pool, {
        username: owner,
        source: "portal-worker-webhook",
        pathName: check.url,
        status: res.status,
        error: new Error(`Webhook ${event} returned HTTP ${res.status}`),
        context: { event },
      });
      return { sent: false, status: res.status };
    }
    return { sent: true, status: res.status };
  } catch (err) {
    await logErrorTrace(pool, {
      username: owner,
      source: "portal-worker-webhook",
      pathName: check.url,
      status: 502,
      error: err,
      context: { event },
    });
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

async function reportWorkerError(pool, owner, boCfg, info) {
  await logErrorTrace(pool, {
    username: owner,
    source: info.source || "portal-explorer-worker",
    pathName: info.pathName,
    status: info.status || 500,
    error: info.error,
    context: {
      portalId: info.portalId || null,
      portalKey: info.portalKey || null,
      errorType: info.errorType || "UNKNOWN",
    },
  });
  await dispatchWebhook(pool, owner, boCfg, "automation_error", {
    source: info.source || "portal-explorer-worker",
    portalId: info.portalId || null,
    portalKey: info.portalKey || null,
    errorType: info.errorType || "UNKNOWN",
    message: redactText(info.error instanceof Error ? info.error.message : String(info.error)).slice(0, 500),
    status: info.status || 500,
  });
}

async function checkBackofficeDuplicate(pool, owner, boCfg, jobHash, job) {
  if (!boCfg.enabled || !boCfg.baseUrl || !boCfg.checkEndpoint) return "SKIPPED";
  const ep = boCfg.checkEndpoint.startsWith("/") ? boCfg.checkEndpoint : `/${boCfg.checkEndpoint}`;
  const target = new URL(`${boCfg.baseUrl}${ep}`);
  target.searchParams.set("jobHash", jobHash);
  target.searchParams.set("applyUrl", job.applyUrl);
  target.searchParams.set("company", job.company);
  target.searchParams.set("title", job.title);

  const check = validateSafeExternalUrl(target.toString(), { allowPrivate: allowPrivateUrls() });
  if (!check.ok) {
    await reportWorkerError(pool, owner, boCfg, {
      source: "portal-backoffice-check",
      pathName: ep,
      status: 400,
      errorType: "SSRF_BLOCKED",
      error: new Error(check.error),
    });
    return "DEFERRED";
  }

  const headers = { accept: "application/json" };
  if (boCfg.apiToken) headers.authorization = `Bearer ${boCfg.apiToken}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(check.url, { method: "GET", headers, signal: controller.signal });
    await logTraffic(pool, {
      username: owner,
      method: "GET",
      pathName: ep,
      status: res.status,
      detail: `worker backoffice dedup hash=${jobHash.slice(0, 12)}`,
    });
    if (!res.ok) return "DEFERRED";
    const data = await res.json().catch(() => null);
    return data && (data.exists === true || data.found === true) ? "FOUND" : "NOT_FOUND";
  } catch (err) {
    await reportWorkerError(pool, owner, boCfg, {
      source: "portal-backoffice-check",
      pathName: ep,
      status: 502,
      errorType: "BACKOFFICE_TIMEOUT",
      error: err,
    });
    return "DEFERRED";
  } finally {
    clearTimeout(timer);
  }
}

function buildCookieHeader(storageStateRaw) {
  const parsed = safeJsonParse(storageStateRaw, {});
  if (!Array.isArray(parsed.cookies)) return "";
  return parsed.cookies
    .filter((c) => c && c.name && c.value !== undefined)
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
}

function extractJobs(raw, mapping, fallbackCompany) {
  const source = mapping.itemsPath ? getByPath(raw, mapping.itemsPath) : raw;
  const list = Array.isArray(source)
    ? source
    : Array.isArray(source?.data)
      ? source.data
      : Array.isArray(source?.jobs)
        ? source.jobs
        : Array.isArray(source?.results)
          ? source.results
          : [];
  return list
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      title: String(getByPath(item, mapping.title || "title") ?? item.position ?? item.jobTitle ?? "").trim(),
      company: String(getByPath(item, mapping.company || "company") ?? item.companyName ?? fallbackCompany).trim(),
      location: String(getByPath(item, mapping.location || "location") ?? item.city ?? "").trim(),
      applyUrl: String(getByPath(item, mapping.applyUrl || "applyUrl") ?? item.url ?? item.link ?? "").trim(),
      description: String(getByPath(item, mapping.description || "description") ?? item.summary ?? "").trim(),
      postedAt: getByPath(item, mapping.postedAt || "postedAt") ?? null,
      externalId: getByPath(item, mapping.externalId || "id") ?? null,
    }));
}

async function processPortal(pool, cred, sess) {
  const owner = String(cred.owner_username).trim().toLowerCase();
  const intervalMin = clampExploreInterval(cred.explore_interval_minutes);
  const now = Date.now();
  const nextExploreAt = now + intervalMin * 60 * 1000;
  const boCfg = await loadBackofficeConfig(pool, owner);

  const urlCheck = validateSafeExternalUrl(cred.explore_url, { allowPrivate: allowPrivateUrls() });
  if (!urlCheck.ok) {
    await pool.execute(
      `UPDATE co_portal_credentials SET next_explore_at = ?, updated_at = ? WHERE id = ?`,
      [nextExploreAt, now, cred.id],
    );
    await reportWorkerError(pool, owner, boCfg, {
      portalId: cred.id,
      portalKey: cred.portal_key,
      pathName: cred.explore_url,
      status: 400,
      errorType: "SSRF_BLOCKED",
      error: new Error(urlCheck.error),
    });
    return;
  }

  const cookieHeader = buildCookieHeader(safeDecryptOptional(sess?.encrypted_storage_state));
  const headersTemplate = safeJsonParse(sess?.headers_template_json, {});
  const fieldMapping = safeJsonParse(sess?.field_mapping_json, {});
  const titleKeywords = safeJsonParse(cred.title_keywords_json, []);
  const locationKeywords = safeJsonParse(cred.location_keywords_json, []);
  const adapterHint = detectPortalAdapter(cred.portal_key, urlCheck.url);
  const acceptHeader = adapterHint === "linkedin_alert"
    ? "text/html,application/rss+xml,application/xml,text/plain;q=0.9,*/*;q=0.8"
    : "application/json,text/html;q=0.9,*/*;q=0.8";
  const headers = { accept: acceptHeader, "user-agent": "career-ops-portal-explorer/0.131.0", ...headersTemplate };
  if (cookieHeader) headers.cookie = cookieHeader;

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(urlCheck.url, { method: "GET", headers, signal: controller.signal });
    const contentType = res.headers?.get?.("content-type") || "";
    const rawText = await res.text();
    const durationMs = Date.now() - startedAt;

    if (!res.ok) {
      const classified = classifyPortalError({ status: res.status, url: res.url || urlCheck.url, loginUrl: cred.login_url, bodyText: rawText.slice(0, 1500) });
      const cooldownUntil = Date.now() + classified.cooldownMs;
      await pool.execute(
        `UPDATE co_portal_sessions SET last_error_type = ?, last_error_message = ?, consecutive_failures = consecutive_failures + 1, cooldown_until = ?, updated_at = ? WHERE portal_id = ? AND owner_username = ?`,
        [classified.type, redactText(`HTTP ${res.status}: ${rawText.slice(0, 300)}`), cooldownUntil, Date.now(), cred.id, owner],
      );
      await pool.execute(
        `UPDATE co_portal_credentials SET health_status = ?, next_explore_at = ?, updated_at = ? WHERE id = ?`,
        [classified.nextHealthStatus, Math.max(nextExploreAt, cooldownUntil), Date.now(), cred.id],
      );
      await logTraffic(pool, { username: owner, pathName: `/worker/portal/${cred.portal_key}`, status: res.status, detail: `cron explore failed type=${classified.type}`, durationMs });
      await reportWorkerError(pool, owner, boCfg, {
        portalId: cred.id,
        portalKey: cred.portal_key,
        pathName: urlCheck.url,
        status: res.status,
        errorType: classified.type,
        error: new Error(`Cron explore ${cred.portal_key} HTTP ${res.status}`),
      });
      return;
    }

    let parsedJobs = [];
    let adapterUsed = adapterHint;
    try {
      const adapterResult = parseAdapterResponse({
        adapter: adapterHint,
        rawText,
        contentType,
        baseUrl: urlCheck.url,
        fieldMapping,
        fallbackCompany: cred.display_name,
      });
      adapterUsed = adapterResult.adapterUsed;
      parsedJobs = adapterResult.jobs;
    } catch {
      const payload = JSON.parse(rawText);
      parsedJobs = extractJobs(payload, fieldMapping, cred.display_name);
      adapterUsed = "generic_json_fallback";
    }
    if (parsedJobs.length === 0 && process.argv.includes("--playwright")) {
      const pwHtml = await fetchWithPlaywrightFallback(urlCheck.url);
      if (pwHtml) {
        const pwParsed = parseAdapterResponse({
          adapter: adapterHint,
          rawText: pwHtml,
          contentType: "text/html",
          baseUrl: urlCheck.url,
          fieldMapping,
          fallbackCompany: cred.display_name,
        });
        parsedJobs = pwParsed.jobs;
        adapterUsed = `${pwParsed.adapterUsed}+playwright`;
      }
    }
    const validated = validateExtractedJobs(parsedJobs);
    if (!validated.valid) {
      await pool.execute(
        `UPDATE co_portal_sessions SET last_error_type = 'SCHEMA_CHANGED', last_error_message = ?, consecutive_failures = consecutive_failures + 1, updated_at = ? WHERE portal_id = ? AND owner_username = ?`,
        [validated.reason || "schema mismatch", Date.now(), cred.id, owner],
      );
      await pool.execute(
        `UPDATE co_portal_credentials SET health_status = 'NEEDS_REANALYZE', next_explore_at = ?, updated_at = ? WHERE id = ?`,
        [nextExploreAt, Date.now(), cred.id],
      );
      await reportWorkerError(pool, owner, boCfg, {
        portalId: cred.id,
        portalKey: cred.portal_key,
        pathName: urlCheck.url,
        status: 422,
        errorType: "SCHEMA_CHANGED",
        error: new Error(validated.reason || "schema mismatch"),
      });
      return;
    }

    let queued = 0;
    for (const job of validated.jobs) {
      const titleOk = titleKeywords.length === 0 || titleKeywords.some((k) => job.title.toLowerCase().includes(String(k).toLowerCase()));
      const locOk = locationKeywords.length === 0 || locationKeywords.some((k) => job.location.toLowerCase().includes(String(k).toLowerCase()));
      if (!titleOk || !locOk) continue;

      const jobHash = computeJobHash({ applyUrl: job.applyUrl, company: job.company, title: job.title });
      const [exists] = await pool.query(`SELECT id FROM co_portal_discovered_jobs WHERE owner_username = ? AND job_hash = ? LIMIT 1`, [owner, jobHash]);
      if (Array.isArray(exists) && exists.length > 0) continue;

      const boStatus = await checkBackofficeDuplicate(pool, owner, boCfg, jobHash, job);
      if (boStatus === "FOUND") {
        await pool.execute(
          `INSERT INTO co_portal_discovered_jobs (id, owner_username, portal_id, portal_key, job_hash, title, company, location, apply_url, description_text, internal_status, backoffice_check_status, webhook_status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DUPLICATE_BACKOFFICE', 'FOUND', 'SKIPPED', ?, ?)`,
          [crypto.randomUUID(), owner, cred.id, cred.portal_key, jobHash, job.title, resolveCleanCompany(job.company, cred.display_name), job.location, job.applyUrl, job.description, Date.now(), Date.now()],
        );
        continue;
      }

      const evalQueueId = crypto.randomUUID();
      await pool.execute(
        `INSERT INTO co_job_queue (id, job_id, username, status, attempts, max_attempts, available_at, created_at)
         VALUES (?, ?, ?, 'pending', 0, 2, ?, ?)`,
        [evalQueueId, `eval:${cred.portal_key}:${jobHash.slice(0, 16)}`, owner, Date.now(), new Date().toISOString()],
      );
      const discoveredId = crypto.randomUUID();
      await pool.execute(
        `INSERT INTO co_portal_discovered_jobs (id, owner_username, portal_id, portal_key, job_hash, title, company, location, apply_url, description_text, internal_status, backoffice_check_status, evaluate_queue_id, webhook_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED_EVALUATE', ?, ?, 'PENDING', ?, ?)`,
        [discoveredId, owner, cred.id, cred.portal_key, jobHash, job.title, resolveCleanCompany(job.company, cred.display_name), job.location, job.applyUrl, job.description, boStatus, evalQueueId, Date.now(), Date.now()],
      );
      const wh = await dispatchWebhook(pool, owner, boCfg, "job_discovered", {
        discoveredId,
        portalKey: cred.portal_key,
        jobHash,
        title: job.title,
        company: job.company,
        location: job.location,
        applyUrl: job.applyUrl,
        backofficeCheckStatus: boStatus,
        evaluateQueueId: evalQueueId,
        status: "PENDING_REVIEW",
      });
      await pool.execute(
        `UPDATE co_portal_discovered_jobs SET webhook_status = ?, updated_at = ? WHERE id = ?`,
        [wh.sent ? "SENT" : wh.skipped ? "SKIPPED" : "FAILED", Date.now(), discoveredId],
      );
      queued += 1;
    }

    const doneAt = Date.now();
    await pool.execute(
      `UPDATE co_portal_sessions SET mock_fixture_json = ?, last_verified_at = ?, last_error_type = NULL, last_error_message = NULL, consecutive_failures = 0, cooldown_until = NULL, jobs_found_last_run = ?, updated_at = ? WHERE portal_id = ? AND owner_username = ?`,
      [JSON.stringify(sanitizeMockFixture(validated.jobs.slice(0, 3))), doneAt, validated.jobs.length, doneAt, cred.id, owner],
    );
    await pool.execute(
      `UPDATE co_portal_credentials SET health_status = 'HEALTHY', last_success_at = ?, next_explore_at = ?, updated_at = ? WHERE id = ?`,
      [doneAt, nextExploreAt, doneAt, cred.id],
    );
    await logTraffic(pool, {
      username: owner,
      pathName: `/worker/portal/${cred.portal_key}`,
      status: 200,
      detail: `cron explore ok adapter=${adapterUsed} found=${validated.jobs.length} queued=${queued} nextIn=${intervalMin}m`,
      durationMs,
    });
  } catch (err) {
    const classified = classifyPortalError({ errorMessage: err instanceof Error ? err.message : String(err), loginUrl: cred.login_url });
    const cooldownUntil = Date.now() + classified.cooldownMs;
    await pool.execute(
      `UPDATE co_portal_sessions SET last_error_type = ?, last_error_message = ?, consecutive_failures = consecutive_failures + 1, cooldown_until = ?, updated_at = ? WHERE portal_id = ? AND owner_username = ?`,
      [classified.type, redactText(err instanceof Error ? err.message : String(err)).slice(0, 300), cooldownUntil, Date.now(), cred.id, owner],
    );
    await pool.execute(
      `UPDATE co_portal_credentials SET health_status = ?, next_explore_at = ?, updated_at = ? WHERE id = ?`,
      [classified.nextHealthStatus, Math.max(nextExploreAt, cooldownUntil), Date.now(), cred.id],
    );
    await reportWorkerError(pool, owner, boCfg, {
      portalId: cred.id,
      portalKey: cred.portal_key,
      pathName: urlCheck.url,
      status: 500,
      errorType: classified.type,
      error: err,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithPlaywrightFallback(targetUrl) {
  const urlCheck = validateSafeExternalUrl(targetUrl, { allowPrivate: allowPrivateUrls() });
  if (!urlCheck.ok) return "";
  let browser;
  try {
    const pw = await import("playwright-core");
    const launcher = pw.chromium || pw.default?.chromium;
    if (!launcher) return "";
    browser = await launcher.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
    const context = await browser.newContext({ userAgent: "career-ops-portal-explorer/0.131.0" });
    const page = await context.newPage();
    await page.goto(urlCheck.url, { waitUntil: "domcontentloaded", timeout: 20_000 });
    return await page.content();
  } catch {
    return "";
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

export async function processEvalQueueItem(pool, item, { minScore = DEFAULT_MIN_SCORE_FIVE, webhookFn = dispatchWebhook } = {}) {
  const threshold = normalizeScoreToFive(minScore);
  const owner = String(item.username || "system").trim().toLowerCase();
  const startedAt = Date.now();
  const [discRows] = await pool.query(
    `SELECT d.*, c.title_keywords_json, c.location_keywords_json
     FROM co_portal_discovered_jobs d
     LEFT JOIN co_portal_credentials c ON c.id = d.portal_id
     WHERE d.evaluate_queue_id = ? AND d.owner_username = ?
     LIMIT 1`,
    [item.id, owner],
  );
  const disc = Array.isArray(discRows) ? discRows[0] : null;
  if (!disc) {
    throw new Error(`Discovered job not found for eval queue ${item.id}`);
  }

  const titleKeywords = safeJsonParse(disc.title_keywords_json, []);
  const locationKeywords = safeJsonParse(disc.location_keywords_json, []);
  const score = computeJobRelevanceScore(
    {
      title: disc.title,
      location: disc.location,
      description: disc.description_text,
      applyUrl: disc.apply_url,
    },
    { titleKeywords, locationKeywords },
  );

  const nextInternal = score >= threshold ? "EVALUATED" : "LOW_SCORE";
  await pool.execute(
    `UPDATE co_portal_discovered_jobs SET internal_status = ?, updated_at = ? WHERE id = ?`,
    [nextInternal, Date.now(), disc.id],
  );

  let webhookSent = false;
  if (score >= threshold) {
    const boCfg = await loadBackofficeConfig(pool, owner);
    const wh = await webhookFn(pool, owner, boCfg, "job_discovered", {
      discoveredId: disc.id,
      portalKey: disc.portal_key,
      jobHash: disc.job_hash,
      title: disc.title,
      company: disc.company,
      location: disc.location,
      applyUrl: disc.apply_url,
      gateScore: score,
      evaluateQueueId: item.id,
      status: "PENDING_REVIEW",
    });
    webhookSent = Boolean(wh?.sent);
  }

  await logTraffic(pool, {
    username: owner,
    pathName: `/worker/eval/${disc.portal_key}`,
    status: 200,
    detail: `eval done score=${score} status=${nextInternal} queue=${item.id}`,
    durationMs: Date.now() - startedAt,
  });

  return { score, internalStatus: nextInternal, portalKey: disc.portal_key, webhookSent };
}

export async function runPortalExplorerCycle(pool, { owner = null, limit = 1, ignoreSchedule = false } = {}) {
  if (isBuildLockActive()) {
    return { skipped: true, reason: "build_lock_active", explored: 0 };
  }
  const maxItems = Math.max(1, Math.min(25, Number(limit || 1)));
  const now = Date.now();
  const params = ignoreSchedule ? [now] : [now, now];
  let ownerClause = "";
  if (owner) {
    ownerClause = "AND c.owner_username = ?";
    params.push(String(owner).trim().toLowerCase());
  }
  params.push(maxItems);
  const dueClause = ignoreSchedule ? "" : "AND (c.next_explore_at IS NULL OR c.next_explore_at <= ?)";

  const [rows] = await pool.query(
    `SELECT c.*, s.encrypted_storage_state, s.headers_template_json, s.field_mapping_json, s.cooldown_until
     FROM co_portal_credentials c
     LEFT JOIN co_portal_sessions s ON s.portal_id = c.id AND s.owner_username = c.owner_username
     WHERE c.enabled = 1
       AND c.health_status <> 'DISABLED'
       ${dueClause}
       AND (s.cooldown_until IS NULL OR s.cooldown_until <= ?)
       ${ownerClause}
     ORDER BY COALESCE(c.next_explore_at, 0) ASC
     LIMIT ?`,
    params,
  );
  const due = Array.isArray(rows) ? rows : [];
  let explored = 0;
  for (const row of due) {
    await processPortal(pool, row, row);
    explored += 1;
  }
  return { skipped: false, explored, due: due.length };
}

export async function scanCustomPortalUrls(pool, { owner, urls = [], titleKeywords = [], locationKeywords = [], minScore = DEFAULT_MIN_SCORE_FIVE, webhookFn = dispatchWebhook } = {}) {
  const threshold = normalizeScoreToFive(minScore);
  const cleanOwner = String(owner || "system").trim().toLowerCase();
  const boCfg = await loadBackofficeConfig(pool, cleanOwner);
  let totalFound = 0;
  let totalQueued = 0;

  for (const rawUrl of urls) {
    const urlCheck = validateSafeExternalUrl(rawUrl, { allowPrivate: allowPrivateUrls() });
    if (!urlCheck.ok) {
      await reportWorkerError(pool, cleanOwner, boCfg, {
        source: "scheduled-custom-portal",
        pathName: String(rawUrl || "").slice(0, 200),
        status: 400,
        errorType: "SSRF_BLOCKED",
        error: new Error(urlCheck.error),
      });
      continue;
    }

    const portalKey = new URL(urlCheck.url).hostname.replace(/^www\./, "").slice(0, 64);
    const adapterHint = detectPortalAdapter(portalKey, urlCheck.url);
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetch(urlCheck.url, {
        method: "GET",
        headers: {
          accept: "application/json,text/html,application/rss+xml;q=0.9,*/*;q=0.8",
          "user-agent": "career-ops-portal-explorer/0.131.0",
        },
        signal: controller.signal,
      });
      const contentType = res.headers?.get?.("content-type") || "";
      const rawText = await res.text();
      if (!res.ok) {
        await reportWorkerError(pool, cleanOwner, boCfg, {
          source: "scheduled-custom-portal",
          portalKey,
          pathName: urlCheck.url,
          status: res.status,
          errorType: "HTTP_ERROR",
          error: new Error(`Custom portal ${portalKey} HTTP ${res.status}`),
        });
        continue;
      }

      const parsed = parseAdapterResponse({
        adapter: adapterHint,
        rawText,
        contentType,
        baseUrl: urlCheck.url,
        fallbackCompany: portalKey,
      });
      const validated = validateExtractedJobs(parsed.jobs);
      if (!validated.valid) continue;
      totalFound += validated.jobs.length;

      for (const job of validated.jobs) {
        const titleOk = titleKeywords.length === 0 || titleKeywords.some((k) => job.title.toLowerCase().includes(String(k).toLowerCase()));
        const locOk = locationKeywords.length === 0 || locationKeywords.some((k) => job.location.toLowerCase().includes(String(k).toLowerCase()));
        if (!titleOk || !locOk) continue;

        const jobHash = computeJobHash({ applyUrl: job.applyUrl, company: job.company, title: job.title });
        const [exists] = await pool.query(
          `SELECT id FROM co_portal_discovered_jobs WHERE owner_username = ? AND job_hash = ? LIMIT 1`,
          [cleanOwner, jobHash],
        );
        if (Array.isArray(exists) && exists.length > 0) continue;

        const boStatus = await checkBackofficeDuplicate(pool, cleanOwner, boCfg, jobHash, job);
        if (boStatus === "FOUND") continue;

        const score = computeJobRelevanceScore(job, { titleKeywords, locationKeywords });
        const discoveredId = crypto.randomUUID();
        const internalStatus = score >= threshold ? "EVALUATED" : "LOW_SCORE";
        await pool.execute(
          `INSERT INTO co_portal_discovered_jobs (id, owner_username, portal_id, portal_key, job_hash, title, company, location, apply_url, description_text, internal_status, backoffice_check_status, webhook_status, created_at, updated_at)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
          [discoveredId, cleanOwner, portalKey, jobHash, job.title, job.company, job.location, job.applyUrl, job.description, internalStatus, boStatus, Date.now(), Date.now()],
        );
        if (score >= threshold) {
          const wh = await webhookFn(pool, cleanOwner, boCfg, "job_discovered", {
            discoveredId,
            portalKey,
            jobHash,
            title: job.title,
            company: job.company,
            location: job.location,
            applyUrl: job.applyUrl,
            gateScore: score,
            status: "PENDING_REVIEW",
          });
          await pool.execute(
            `UPDATE co_portal_discovered_jobs SET webhook_status = ?, updated_at = ? WHERE id = ?`,
            [wh?.sent ? "SENT" : wh?.skipped ? "SKIPPED" : "FAILED", Date.now(), discoveredId],
          );
          totalQueued += 1;
        }
      }

      await logTraffic(pool, {
        username: cleanOwner,
        pathName: `/scheduled/custom/${portalKey}`,
        status: 200,
        detail: `custom scan ok adapter=${parsed.adapterUsed} found=${validated.jobs.length} queued=${totalQueued}`,
        durationMs: Date.now() - startedAt,
      });
    } catch (err) {
      await reportWorkerError(pool, cleanOwner, boCfg, {
        source: "scheduled-custom-portal",
        portalKey,
        pathName: urlCheck.url,
        status: 500,
        errorType: "CUSTOM_PORTAL_FAILED",
        error: err,
      });
    } finally {
      clearTimeout(timer);
    }
  }
  return { found: totalFound, queued: totalQueued };
}

export async function consumeEvalQueue(pool, { limit = 1, minScore = DEFAULT_MIN_SCORE_FIVE, webhookFn = dispatchWebhook } = {}) {
  const maxItems = Math.max(1, Math.min(5, Number(limit || 1)));
  const threshold = normalizeScoreToFive(minScore);
  const [rows] = await pool.query(
    `SELECT id, job_id, username, attempts, max_attempts
     FROM co_job_queue
     WHERE status = 'pending' AND job_id LIKE 'eval:%'
     ORDER BY available_at ASC, created_at ASC
     LIMIT ?`,
    [maxItems],
  );
  const items = Array.isArray(rows) ? rows : [];
  let processed = 0;

  for (const item of items) {
    const owner = String(item.username || "system").trim().toLowerCase();
    const startedAt = Date.now();
    await pool.execute(
      `UPDATE co_job_queue SET status = 'processing', attempts = attempts + 1, updated_at = ? WHERE id = ? AND status = 'pending'`,
      [new Date().toISOString(), item.id],
    );

    try {
      const [discRows] = await pool.query(
        `SELECT d.*, c.title_keywords_json, c.location_keywords_json
         FROM co_portal_discovered_jobs d
         LEFT JOIN co_portal_credentials c ON c.id = d.portal_id
         WHERE d.evaluate_queue_id = ? AND d.owner_username = ?
         LIMIT 1`,
        [item.id, owner],
      );
      const disc = Array.isArray(discRows) ? discRows[0] : null;
      if (!disc) {
        throw new Error(`Discovered job not found for eval queue ${item.id}`);
      }

      const titleKeywords = safeJsonParse(disc.title_keywords_json, []);
      const locationKeywords = safeJsonParse(disc.location_keywords_json, []);
      const score = computeJobRelevanceScore(
        {
          title: disc.title,
          location: disc.location,
          description: disc.description_text,
          applyUrl: disc.apply_url,
        },
        { titleKeywords, locationKeywords },
      );

      const nextInternal = score >= threshold ? "EVALUATED" : "LOW_SCORE";
      await pool.execute(
        `UPDATE co_portal_discovered_jobs SET internal_status = ?, updated_at = ? WHERE id = ?`,
        [nextInternal, Date.now(), disc.id],
      );

      if (score >= threshold) {
        const boCfg = await loadBackofficeConfig(pool, owner);
        await webhookFn(pool, owner, boCfg, "job_discovered", {
          discoveredId: disc.id,
          portalKey: disc.portal_key,
          jobHash: disc.job_hash,
          title: disc.title,
          company: disc.company,
          location: disc.location,
          applyUrl: disc.apply_url,
          gateScore: score,
          evaluateQueueId: item.id,
          status: "PENDING_REVIEW",
        });
      }

      await pool.execute(
        `UPDATE co_job_queue SET status = 'completed', finished_at = ?, last_error = NULL WHERE id = ?`,
        [Date.now(), item.id],
      );
      await logTraffic(pool, {
        username: owner,
        pathName: `/worker/eval/${disc.portal_key}`,
        status: 200,
        detail: `eval done score=${score} status=${nextInternal} queue=${item.id}`,
        durationMs: Date.now() - startedAt,
      });
      processed += 1;
    } catch (err) {
      const nextAttempts = Number(item.attempts || 0) + 1;
      const maxAttempts = Number(item.max_attempts || 2);
      const nextStatus = nextAttempts >= maxAttempts ? "failed" : "pending";
      const backoffMs = Date.now() + nextAttempts * 5 * 60 * 1000;
      await pool.execute(
        `UPDATE co_job_queue SET status = ?, available_at = ?, last_error = ?, updated_at = ? WHERE id = ?`,
        [nextStatus, backoffMs, redactText(err instanceof Error ? err.message : String(err)).slice(0, 500), new Date().toISOString(), item.id],
      );
      const boCfg = await loadBackofficeConfig(pool, owner).catch(() => ({ enabled: false }));
      await reportWorkerError(pool, owner, boCfg, {
        source: "portal-eval-consumer",
        pathName: `/worker/eval/${item.job_id}`,
        status: 500,
        errorType: "EVAL_CONSUMER_FAILED",
        error: err,
      });
    }
  }

  return { processed, total: items.length };
}

async function main() {
  if (isBuildLockActive()) {
    console.log(`[portal-explorer-worker] skipped: build lock active (${BUILD_LOCK_PATH})`);
    return;
  }
  const dryRun = process.argv.includes("--dry-run");
  const consumeOnly = process.argv.includes("--consume-eval");
  const exploreOnly = process.argv.includes("--explore-only");
  const limitArgIdx = process.argv.indexOf("--limit");
  const limit = limitArgIdx >= 0 ? Math.max(1, Math.min(5, Number(process.argv[limitArgIdx + 1] || 1))) : 1;

  if (!acquireWorkerLock()) {
    console.log("[portal-explorer-worker] skipped: another worker instance holds lock");
    return;
  }

  let pool;
  try {
    loadRuntimeEnv();
    const { default: mysql } = await import("mysql2/promise");
    pool = mysql.createPool(buildPoolOptions());
    let explored = 0;
    if (!consumeOnly) {
      const now = Date.now();
      const [rows] = await pool.query(
        `SELECT c.*, s.encrypted_storage_state, s.headers_template_json, s.field_mapping_json, s.cooldown_until
         FROM co_portal_credentials c
         LEFT JOIN co_portal_sessions s ON s.portal_id = c.id AND s.owner_username = c.owner_username
         WHERE c.enabled = 1
           AND c.health_status <> 'DISABLED'
           AND (c.next_explore_at IS NULL OR c.next_explore_at <= ?)
           AND (s.cooldown_until IS NULL OR s.cooldown_until <= ?)
         ORDER BY COALESCE(c.next_explore_at, 0) ASC
         LIMIT ?`,
        [now, now, limit],
      );
      const due = Array.isArray(rows) ? rows : [];
      if (dryRun) {
        console.log(`[portal-explorer-worker] dry-run due=${due.map((d) => `${d.owner_username}:${d.portal_key}`).join(",") || "none"}`);
      } else {
        for (const row of due) {
          await processPortal(pool, row, row);
          explored += 1;
        }
      }
    }

    let consumed = 0;
    if (!exploreOnly && !dryRun) {
      const evalRes = await consumeEvalQueue(pool, { limit });
      consumed = evalRes.processed;
    }

    if (!dryRun) {
      console.log(`[portal-explorer-worker] explored=${explored} evalConsumed=${consumed}`);
    }
  } finally {
    if (pool) await pool.end().catch(() => {});
    releaseWorkerLock();
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  main().catch((err) => {
    console.error("[portal-explorer-worker] fatal:", redactText(err instanceof Error ? err.message : String(err)));
    process.exitCode = 1;
  });
}
