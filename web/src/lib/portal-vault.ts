import crypto from "node:crypto";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { recordErrorLog, redactSecrets } from "@/lib/error-logger";
import { appendTrafficLog } from "@/lib/auth-rbac";
import {
  classifyPortalError,
  computeJobHash,
  decryptVaultSecret,
  encryptVaultSecret,
  maskSecretValue,
  sanitizeMockFixture,
  validateExtractedJobs as validateExtractedJobsRaw,
  validateSafeExternalUrl as validateSafeExternalUrlRaw,
} from "@/lib/portal-vault-crypto.mjs";
import {
  detectPortalAdapter as detectPortalAdapterRaw,
  parseAdapterResponse as parseAdapterResponseRaw,
  renderPageWithPlaywright as renderPageWithPlaywrightRaw,
} from "../../scripts/portal-adapters.mjs";

function parseViaPortalAdapters(args: {
  portalKey: string;
  baseUrl: string;
  rawText: string;
  contentType: string;
  fieldMapping: Record<string, unknown>;
  fallbackCompany: string;
}): { adapterUsed: string; jobs: ValidatedJob[] } {
  const adapter = detectPortalAdapterRaw(args.portalKey, args.baseUrl);
  const res = parseAdapterResponseRaw({
    adapter,
    rawText: args.rawText,
    contentType: args.contentType,
    baseUrl: args.baseUrl,
    fieldMapping: args.fieldMapping,
    fallbackCompany: args.fallbackCompany,
  }) as { adapterUsed?: string; jobs?: unknown[] };
  return {
    adapterUsed: String(res?.adapterUsed || adapter || "auto"),
    jobs: Array.isArray(res?.jobs) ? (res.jobs as ValidatedJob[]) : [],
  };
}

type ValidatedUrlResult = { ok: true; url: string } | { ok: false; error: string };
type ValidatedJob = {
  title: string;
  company: string;
  location: string;
  applyUrl: string;
  description: string;
  postedAt: string | null;
  externalId: string | null;
};

function validateSafeExternalUrl(
  rawUrl: string,
  options: { allowHttp?: boolean; allowPrivate?: boolean } = {},
): ValidatedUrlResult {
  const res = validateSafeExternalUrlRaw(rawUrl, options) as { ok: boolean; url?: string; error?: string };
  if (res.ok && typeof res.url === "string" && res.url) {
    return { ok: true, url: res.url };
  }
  return { ok: false, error: String(res.error || "Invalid URL") };
}

function validateExtractedJobs(
  jobs: unknown,
): { valid: boolean; jobs: ValidatedJob[]; reason: string | null } {
  const res = validateExtractedJobsRaw(jobs) as {
    valid: boolean;
    jobs: Array<Record<string, unknown>>;
    reason: string | null;
  };
  const typed: ValidatedJob[] = (Array.isArray(res.jobs) ? res.jobs : []).map((j) => ({
    title: String(j.title || ""),
    company: String(j.company || ""),
    location: String(j.location || ""),
    applyUrl: String(j.applyUrl || ""),
    description: String(j.description || ""),
    postedAt: j.postedAt ? String(j.postedAt) : null,
    externalId: j.externalId ? String(j.externalId) : null,
  }));
  return { valid: Boolean(res.valid && typed.length > 0), jobs: typed, reason: res.reason || null };
}

export type PortalHealthStatus =
  | "HEALTHY"
  | "STALE"
  | "NEEDS_REANALYZE"
  | "NEEDS_MANUAL_AUTH"
  | "DISABLED";

export type PortalAuthType = "none" | "form_login" | "cookie_import" | "bearer_token";
export type PortalStrategy = "api_replay" | "playwright_dom";

export type UserPortalPublic = {
  id: string;
  ownerUsername: string;
  portalKey: string;
  displayName: string;
  careersUrl: string;
  provider: string;
  enabled: boolean;
  syncedAt: number;
};

export type PortalCredentialPublic = {
  id: string;
  ownerUsername: string;
  userPortalId: string | null;
  portalKey: string;
  displayName: string;
  loginUrl: string;
  exploreUrl: string;
  authType: PortalAuthType;
  username: string;
  hasPassword: boolean;
  strategy: PortalStrategy;
  titleKeywords: string[];
  locationKeywords: string[];
  healthStatus: PortalHealthStatus;
  enabled: boolean;
  exploreIntervalMinutes: number;
  nextExploreAt: number | null;
  hasSession: boolean;
  hasPreviousConfig: boolean;
  sessionExpiresAt: number | null;
  lastLoginAt: number | null;
  lastSuccessAt: number | null;
  lastErrorType: string | null;
  lastErrorMessage: string | null;
  consecutiveFailures: number;
  cooldownUntil: number | null;
  jobsFoundLastRun: number;
  updatedAt: number;
};

export type ExternalBackofficeConfigPublic = {
  enabled: boolean;
  baseUrl: string;
  checkEndpoint: string;
  webhookUrl: string;
  hasApiToken: boolean;
  apiTokenMasked: string;
  hasCallbackToken: boolean;
  callbackTokenMasked: string;
  minScoreThreshold: number;
  updatedAt: number | null;
};

type BackofficeRuntimeConfig = {
  enabled: boolean;
  baseUrl: string;
  checkEndpoint: string;
  webhookUrl: string;
  apiToken: string;
  callbackToken: string;
  minScoreThreshold: number;
  updatedAt: number | null;
};

type FieldMapping = {
  itemsPath?: string;
  title?: string;
  company?: string;
  location?: string;
  applyUrl?: string;
  description?: string;
  postedAt?: string;
  externalId?: string;
};

type PortalSessionRow = {
  portal_id: string;
  owner_username: string;
  encrypted_storage_state: string | null;
  captured_endpoints_json: string | null;
  headers_template_json: string | null;
  field_mapping_json: string | null;
  previous_config_json: string | null;
  mock_fixture_json: string | null;
  expires_at: number | null;
  last_verified_at: number | null;
  last_login_at: number | null;
  last_error_type: string | null;
  last_error_message: string | null;
  consecutive_failures: number;
  cooldown_until: number | null;
  jobs_found_last_run: number;
  updated_at: number;
};

type PortalCredentialRow = {
  id: string;
  owner_username: string;
  user_portal_id?: string | null;
  portal_key: string;
  display_name: string;
  login_url: string;
  explore_url: string;
  auth_type: string;
  username: string;
  encrypted_password: string | null;
  strategy: string;
  title_keywords_json: string | null;
  location_keywords_json: string | null;
  health_status: string;
  enabled: number;
  explore_interval_minutes?: number;
  next_explore_at?: number | null;
  last_success_at: number | null;
  created_at: number;
  updated_at: number;
};

const MAX_AUTO_RELOGIN_ATTEMPTS = 2;

function normalizeOwner(username: string): string {
  return String(username || "").trim().toLowerCase();
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function cleanKeywordList(val: unknown, limit = 30): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((x) => String(x || "").trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, limit);
}

function getByPath(obj: unknown, pathStr: string): unknown {
  if (!pathStr) return obj;
  const parts = pathStr.split(".").map((p) => p.trim()).filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function allowPrivateUrls(): boolean {
  return process.env.CAREER_OPS_ALLOW_PRIVATE_WEBHOOKS === "1";
}

function safeDecryptOptional(ciphertext: string | null | undefined): string {
  if (!ciphertext) return "";
  try {
    return decryptVaultSecret(ciphertext);
  } catch {
    return "";
  }
}

async function logVaultTraffic(entry: {
  username: string;
  ip?: string;
  method?: string;
  path: string;
  status: number;
  detail: string;
  durationMs?: number;
}): Promise<void> {
  try {
    await appendTrafficLog({
      username: entry.username,
      ip: entry.ip || "-",
      category: "PORTAL_VAULT",
      method: entry.method || "POST",
      path: entry.path,
      status: entry.status,
      detail: redactSecrets(entry.detail).slice(0, 300),
      durationMs: entry.durationMs,
    });
  } catch {
  }
}

async function loadBackofficeRuntimeConfig(username: string): Promise<BackofficeRuntimeConfig> {
  const empty: BackofficeRuntimeConfig = {
    enabled: false,
    baseUrl: "",
    checkEndpoint: "",
    webhookUrl: "",
    apiToken: "",
    callbackToken: "",
    minScoreThreshold: 3.5,
    updatedAt: null,
  };
  if (!isMysqlEnabled()) return empty;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const owner = normalizeOwner(username);
  const [rows] = await pool.query(
    `SELECT enabled, base_url, check_endpoint, webhook_url, encrypted_api_token, encrypted_callback_token, min_score_threshold, updated_at
     FROM co_user_backoffice_config WHERE owner_username = ? LIMIT 1`,
    [owner],
  );
  const list = Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
  if (list.length === 0) return empty;
  const r = list[0];
  return {
    enabled: Number(r.enabled || 0) === 1,
    baseUrl: String(r.base_url || ""),
    checkEndpoint: String(r.check_endpoint || ""),
    webhookUrl: String(r.webhook_url || ""),
    apiToken: safeDecryptOptional(r.encrypted_api_token ? String(r.encrypted_api_token) : null),
    callbackToken: safeDecryptOptional(r.encrypted_callback_token ? String(r.encrypted_callback_token) : null),
    minScoreThreshold: Math.max(0, Math.min(5, Number(r.min_score_threshold ?? 3.5))),
    updatedAt: r.updated_at ? Number(r.updated_at) : null,
  };
}

export async function getUserBackofficeConfig(username: string): Promise<ExternalBackofficeConfigPublic> {
  const cfg = await loadBackofficeRuntimeConfig(username);
  return {
    enabled: cfg.enabled,
    baseUrl: cfg.baseUrl,
    checkEndpoint: cfg.checkEndpoint,
    webhookUrl: cfg.webhookUrl,
    hasApiToken: Boolean(cfg.apiToken),
    apiTokenMasked: maskSecretValue(cfg.apiToken),
    hasCallbackToken: Boolean(cfg.callbackToken),
    callbackTokenMasked: maskSecretValue(cfg.callbackToken),
    minScoreThreshold: cfg.minScoreThreshold,
    updatedAt: cfg.updatedAt,
  };
}

export async function saveUserBackofficeConfig(
  username: string,
  input: {
    enabled?: boolean;
    baseUrl?: string;
    checkEndpoint?: string;
    webhookUrl?: string;
    apiToken?: string;
    callbackToken?: string;
    minScoreThreshold?: number;
  },
  ip = "-",
): Promise<ExternalBackofficeConfigPublic> {
  if (!isMysqlEnabled()) {
    throw new Error("MySQL is required for external backoffice configuration");
  }
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const existing = await loadBackofficeRuntimeConfig(owner);
  const enabled = Boolean(input.enabled ?? existing.enabled);
  const baseUrl = String(input.baseUrl ?? existing.baseUrl).trim().replace(/\/+$/, "");
  const checkEndpoint = String(input.checkEndpoint ?? existing.checkEndpoint).trim();
  const webhookUrl = String(input.webhookUrl ?? existing.webhookUrl).trim();
  const rawThreshold = Number(input.minScoreThreshold ?? existing.minScoreThreshold ?? 3.5);
  const minScoreThreshold = Math.max(0, Math.min(5, Number.isFinite(rawThreshold) ? (rawThreshold > 10 ? rawThreshold / 20 : rawThreshold > 5 ? rawThreshold / 2 : rawThreshold) : 3.5));

  if (baseUrl) {
    const check = validateSafeExternalUrl(baseUrl, { allowPrivate: allowPrivateUrls() });
    if (!check.ok) throw new Error(`Invalid baseUrl: ${check.error}`);
  }
  if (webhookUrl) {
    const check = validateSafeExternalUrl(webhookUrl, { allowPrivate: allowPrivateUrls() });
    if (!check.ok) throw new Error(`Invalid webhookUrl: ${check.error}`);
  }
  if (enabled && !webhookUrl && !baseUrl) {
    throw new Error("Provide baseUrl or webhookUrl when enabling external backoffice");
  }

  const nextApiToken = input.apiToken !== undefined ? String(input.apiToken).trim() : existing.apiToken;
  const nextCallbackToken = input.callbackToken !== undefined ? String(input.callbackToken).trim() : existing.callbackToken;
  const encryptedApiToken = nextApiToken ? encryptVaultSecret(nextApiToken) : null;
  const encryptedCallbackToken = nextCallbackToken ? encryptVaultSecret(nextCallbackToken) : null;
  const now = Date.now();

  const pool = getMysqlPool();
  await pool.execute(
    `INSERT INTO co_user_backoffice_config
      (owner_username, enabled, base_url, check_endpoint, webhook_url, encrypted_api_token, encrypted_callback_token, min_score_threshold, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       enabled = VALUES(enabled),
       base_url = VALUES(base_url),
       check_endpoint = VALUES(check_endpoint),
       webhook_url = VALUES(webhook_url),
       encrypted_api_token = VALUES(encrypted_api_token),
       encrypted_callback_token = VALUES(encrypted_callback_token),
       min_score_threshold = VALUES(min_score_threshold),
       updated_at = VALUES(updated_at)`,
    [
      owner,
      enabled ? 1 : 0,
      baseUrl || null,
      checkEndpoint || null,
      webhookUrl || null,
      encryptedApiToken,
      encryptedCallbackToken,
      minScoreThreshold,
      now,
    ],
  );

  await logVaultTraffic({
    username: owner,
    ip,
    method: "PUT",
    path: "/api/portals/vault/backoffice-config",
    status: 200,
    detail: `backoffice_config updated enabled=${enabled}`,
  });

  return getUserBackofficeConfig(owner);
}

export async function dispatchBackofficeWebhook(input: {
  username: string;
  event: "job_discovered" | "automation_error" | "portal_health_alert";
  payload: Record<string, unknown>;
  ip?: string;
}): Promise<{ sent: boolean; status?: number; skippedReason?: string; error?: string }> {
  const owner = normalizeOwner(input.username);
  const cfg = await loadBackofficeRuntimeConfig(owner);
  if (!cfg.enabled || !cfg.webhookUrl) {
    return { sent: false, skippedReason: "external_backoffice_disabled" };
  }
  const urlCheck = validateSafeExternalUrl(cfg.webhookUrl, { allowPrivate: allowPrivateUrls() });
  if (!urlCheck.ok) {
    return { sent: false, error: urlCheck.error };
  }

  const startedAt = Date.now();
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (cfg.apiToken) {
    headers.authorization = `Bearer ${cfg.apiToken}`;
  }
  if (cfg.callbackToken) {
    headers["x-callback-token"] = cfg.callbackToken;
  }

  const body = JSON.stringify({
    event: input.event,
    source: "career-ops",
    ownerUsername: owner,
    timestamp: new Date().toISOString(),
    callbackToken: cfg.callbackToken || undefined,
    data: input.payload,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(urlCheck.url, {
      method: "POST",
      headers,
      body,
      signal: controller.signal,
    });
    const durationMs = Date.now() - startedAt;
    await logVaultTraffic({
      username: owner,
      ip: input.ip,
      method: "POST",
      path: `webhook:${input.event}`,
      status: res.status,
      detail: `webhook dispatched event=${input.event} ok=${res.ok}`,
      durationMs,
    });
    if (!res.ok) {
      const errText = redactSecrets(await res.text().catch(() => "")).slice(0, 400);
      await recordErrorLog({
        username: owner,
        ip: input.ip || "-",
        source: "portal-webhook",
        method: "POST",
        path: urlCheck.url,
        status: res.status,
        error: new Error(`Webhook ${input.event} returned HTTP ${res.status}: ${errText}`),
        context: { event: input.event },
      });
      return { sent: false, status: res.status, error: `HTTP ${res.status}` };
    }
    return { sent: true, status: res.status };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    await logVaultTraffic({
      username: owner,
      ip: input.ip,
      method: "POST",
      path: `webhook:${input.event}`,
      status: 502,
      detail: `webhook failed event=${input.event}`,
      durationMs,
    });
    await recordErrorLog({
      username: owner,
      ip: input.ip || "-",
      source: "portal-webhook",
      method: "POST",
      path: urlCheck.url,
      status: 502,
      error: err,
      context: { event: input.event },
    });
    return { sent: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}

async function reportAutomationError(input: {
  username: string;
  source: string;
  path: string;
  error: unknown;
  status?: number;
  portalId?: string;
  portalKey?: string;
  errorType?: string;
  ip?: string;
  context?: Record<string, unknown>;
}): Promise<void> {
  const message = redactSecrets(input.error instanceof Error ? input.error.message : String(input.error || "Unknown error"));
  await recordErrorLog({
    username: input.username,
    ip: input.ip || "-",
    source: input.source,
    method: "POST",
    path: input.path,
    status: input.status || 500,
    error: input.error,
    context: {
      portalId: input.portalId || null,
      portalKey: input.portalKey || null,
      errorType: input.errorType || "UNKNOWN",
      ...(input.context || {}),
    },
  });

  await dispatchBackofficeWebhook({
    username: input.username,
    event: "automation_error",
    ip: input.ip,
    payload: {
      source: input.source,
      portalId: input.portalId || null,
      portalKey: input.portalKey || null,
      errorType: input.errorType || "UNKNOWN",
      message: message.slice(0, 500),
      status: input.status || 500,
    },
  });
}

export async function checkExternalBackofficeJobExists(input: {
  username: string;
  jobHash: string;
  applyUrl: string;
  company: string;
  title: string;
  ip?: string;
}): Promise<"FOUND" | "NOT_FOUND" | "SKIPPED" | "DEFERRED"> {
  const owner = normalizeOwner(input.username);
  const cfg = await loadBackofficeRuntimeConfig(owner);
  if (!cfg.enabled || !cfg.baseUrl || !cfg.checkEndpoint) {
    return "SKIPPED";
  }

  const endpointPath = cfg.checkEndpoint.startsWith("/") ? cfg.checkEndpoint : `/${cfg.checkEndpoint}`;
  const target = new URL(`${cfg.baseUrl}${endpointPath}`);
  target.searchParams.set("jobHash", input.jobHash);
  target.searchParams.set("applyUrl", input.applyUrl);
  target.searchParams.set("company", input.company);
  target.searchParams.set("title", input.title);

  const urlCheck = validateSafeExternalUrl(target.toString(), { allowPrivate: allowPrivateUrls() });
  if (!urlCheck.ok) {
    await reportAutomationError({
      username: owner,
      source: "portal-backoffice-check",
      path: endpointPath,
      status: 400,
      error: new Error(`Blocked unsafe backoffice check URL: ${urlCheck.error}`),
      errorType: "SSRF_BLOCKED",
      ip: input.ip,
    });
    return "DEFERRED";
  }

  const headers: Record<string, string> = { accept: "application/json" };
  if (cfg.apiToken) headers.authorization = `Bearer ${cfg.apiToken}`;

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(urlCheck.url, { method: "GET", headers, signal: controller.signal });
    const durationMs = Date.now() - startedAt;
    await logVaultTraffic({
      username: owner,
      ip: input.ip,
      method: "GET",
      path: endpointPath,
      status: res.status,
      detail: `backoffice_dedup_check jobHash=${input.jobHash.slice(0, 12)}`,
      durationMs,
    });
    if (!res.ok) {
      await reportAutomationError({
        username: owner,
        source: "portal-backoffice-check",
        path: endpointPath,
        status: res.status,
        error: new Error(`Backoffice dedup check returned HTTP ${res.status}`),
        errorType: "BACKOFFICE_HTTP_ERROR",
        ip: input.ip,
      });
      return "DEFERRED";
    }
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (data && (data.exists === true || data.found === true)) {
      return "FOUND";
    }
    return "NOT_FOUND";
  } catch (err) {
    await reportAutomationError({
      username: owner,
      source: "portal-backoffice-check",
      path: endpointPath,
      status: 502,
      error: err,
      errorType: "BACKOFFICE_TIMEOUT",
      ip: input.ip,
    });
    return "DEFERRED";
  } finally {
    clearTimeout(timer);
  }
}

function mapRowToPublic(row: PortalCredentialRow, session?: PortalSessionRow | null): PortalCredentialPublic {
  return {
    id: row.id,
    ownerUsername: row.owner_username,
    userPortalId: row.user_portal_id ? String(row.user_portal_id) : null,
    portalKey: row.portal_key,
    displayName: row.display_name,
    loginUrl: row.login_url,
    exploreUrl: row.explore_url,
    authType: (row.auth_type as PortalAuthType) || "none",
    username: row.username || "",
    hasPassword: Boolean(row.encrypted_password),
    strategy: (row.strategy as PortalStrategy) || "api_replay",
    titleKeywords: safeJsonParse<string[]>(row.title_keywords_json, []),
    locationKeywords: safeJsonParse<string[]>(row.location_keywords_json, []),
    healthStatus: (row.health_status as PortalHealthStatus) || "STALE",
    enabled: Number(row.enabled || 0) === 1,
    exploreIntervalMinutes: Number(row.explore_interval_minutes ?? 360),
    nextExploreAt: row.next_explore_at ? Number(row.next_explore_at) : null,
    hasSession: Boolean(session?.encrypted_storage_state),
    hasPreviousConfig: Boolean(session?.previous_config_json),
    sessionExpiresAt: session?.expires_at ? Number(session.expires_at) : null,
    lastLoginAt: session?.last_login_at ? Number(session.last_login_at) : null,
    lastSuccessAt: row.last_success_at ? Number(row.last_success_at) : null,
    lastErrorType: session?.last_error_type || null,
    lastErrorMessage: session?.last_error_message ? redactSecrets(session.last_error_message) : null,
    consecutiveFailures: Number(session?.consecutive_failures || 0),
    cooldownUntil: session?.cooldown_until ? Number(session.cooldown_until) : null,
    jobsFoundLastRun: Number(session?.jobs_found_last_run || 0),
    updatedAt: Number(row.updated_at || 0),
  };
}

export function toPortalKey(name: string): string {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

export async function listUserPortals(username: string): Promise<UserPortalPublic[]> {
  if (!isMysqlEnabled()) return [];
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT id, owner_username, portal_key, display_name, careers_url, provider, enabled, synced_at
     FROM co_user_portals WHERE owner_username = ? ORDER BY display_name ASC`,
    [owner],
  );
  return (Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []).map((r) => ({
    id: String(r.id),
    ownerUsername: String(r.owner_username),
    portalKey: String(r.portal_key),
    displayName: String(r.display_name),
    careersUrl: String(r.careers_url || ""),
    provider: String(r.provider || ""),
    enabled: Number(r.enabled ?? 1) === 1,
    syncedAt: Number(r.synced_at || 0),
  }));
}

export async function syncUserPortalsToMysql(
  username: string,
  watched: Array<{ name: string; careers_url?: string; provider?: string; enabled?: boolean }>,
): Promise<UserPortalPublic[]> {
  if (!isMysqlEnabled()) return [];
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const pool = getMysqlPool();
  const now = Date.now();
  const activeKeys: string[] = [];

  for (const item of Array.isArray(watched) ? watched : []) {
    const displayName = String(item?.name || "").trim().slice(0, 120);
    const portalKey = toPortalKey(displayName);
    if (!portalKey || !displayName) continue;
    activeKeys.push(portalKey);
    const careersUrl = String(item?.careers_url || "").trim();
    const provider = String(item?.provider || "").trim().slice(0, 64);
    const enabled = item?.enabled === false ? 0 : 1;
    await pool.execute(
      `INSERT INTO co_user_portals (id, owner_username, portal_key, display_name, careers_url, provider, enabled, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         display_name = VALUES(display_name),
         careers_url = VALUES(careers_url),
         provider = VALUES(provider),
         enabled = VALUES(enabled),
         synced_at = VALUES(synced_at)`,
      [crypto.randomUUID(), owner, portalKey, displayName, careersUrl, provider, enabled, now],
    );
  }

  return listUserPortals(owner);
}

export async function listPortalCredentials(username: string): Promise<PortalCredentialPublic[]> {
  if (!isMysqlEnabled()) return [];
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const pool = getMysqlPool();
  const [credRows] = await pool.query(
    `SELECT * FROM co_portal_credentials WHERE owner_username = ? ORDER BY updated_at DESC`,
    [owner],
  );
  const creds = Array.isArray(credRows) ? (credRows as PortalCredentialRow[]) : [];
  if (creds.length === 0) return [];
  const [sessRows] = await pool.query(
    `SELECT * FROM co_portal_sessions WHERE owner_username = ?`,
    [owner],
  );
  const sessMap = new Map<string, PortalSessionRow>();
  for (const s of Array.isArray(sessRows) ? (sessRows as PortalSessionRow[]) : []) {
    sessMap.set(s.portal_id, s);
  }
  return creds.map((c) => mapRowToPublic(c, sessMap.get(c.id) || null));
}

export async function getPortalCredentialById(username: string, id: string): Promise<PortalCredentialPublic | null> {
  if (!isMysqlEnabled()) return null;
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const pool = getMysqlPool();
  const [credRows] = await pool.query(
    `SELECT * FROM co_portal_credentials WHERE id = ? AND owner_username = ? LIMIT 1`,
    [id, owner],
  );
  const creds = Array.isArray(credRows) ? (credRows as PortalCredentialRow[]) : [];
  if (creds.length === 0) return null;
  const [sessRows] = await pool.query(
    `SELECT * FROM co_portal_sessions WHERE portal_id = ? AND owner_username = ? LIMIT 1`,
    [id, owner],
  );
  const sess = Array.isArray(sessRows) && sessRows.length > 0 ? (sessRows[0] as PortalSessionRow) : null;
  return mapRowToPublic(creds[0], sess);
}

export async function createPortalCredential(
  username: string,
  input: {
    userPortalId?: string;
    portalKey?: string;
    displayName?: string;
    loginUrl?: string;
    exploreUrl?: string;
    authType?: PortalAuthType;
    loginUsername?: string;
    loginPassword?: string;
    strategy?: PortalStrategy;
    titleKeywords?: string[];
    locationKeywords?: string[];
    enabled?: boolean;
    exploreIntervalMinutes?: number;
  },
  ip = "-",
): Promise<PortalCredentialPublic> {
  if (!isMysqlEnabled()) {
    throw new Error("MySQL is required for portal vault");
  }
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const pool = getMysqlPool();
  const requestedUserPortalId = String(input.userPortalId || "").trim();
  let linkedUserPortal: UserPortalPublic | null = null;
  if (requestedUserPortalId) {
    const [upRows] = await pool.query(
      `SELECT id, owner_username, portal_key, display_name, careers_url, provider, enabled, synced_at
       FROM co_user_portals WHERE id = ? AND owner_username = ? LIMIT 1`,
      [requestedUserPortalId, owner],
    );
    const found = Array.isArray(upRows) && upRows.length > 0 ? (upRows[0] as Record<string, unknown>) : null;
    if (!found) {
      throw new Error("Selected user portal not found or not owned by current user");
    }
    linkedUserPortal = {
      id: String(found.id),
      ownerUsername: String(found.owner_username),
      portalKey: String(found.portal_key),
      displayName: String(found.display_name),
      careersUrl: String(found.careers_url || ""),
      provider: String(found.provider || ""),
      enabled: Number(found.enabled ?? 1) === 1,
      syncedAt: Number(found.synced_at || 0),
    };
  } else {
    throw new Error("userPortalId is required: link credential to one of your tracked portals");
  }

  const portalKey = linkedUserPortal.portalKey;
  const displayName = String(input.displayName || linkedUserPortal.displayName).trim().slice(0, 120);
  const rawExploreUrl = String(input.exploreUrl || linkedUserPortal.careersUrl || "").trim();
  const exploreCheck = validateSafeExternalUrl(rawExploreUrl, { allowPrivate: allowPrivateUrls() });
  if (!exploreCheck.ok) throw new Error(`Invalid exploreUrl: ${exploreCheck.error}`);
  let loginUrl = "";
  if (input.loginUrl && String(input.loginUrl).trim()) {
    const loginCheck = validateSafeExternalUrl(input.loginUrl, { allowPrivate: allowPrivateUrls() });
    if (!loginCheck.ok) throw new Error(`Invalid loginUrl: ${loginCheck.error}`);
    loginUrl = loginCheck.url;
  }

  const authType: PortalAuthType = ["none", "form_login", "cookie_import", "bearer_token"].includes(String(input.authType))
    ? (input.authType as PortalAuthType)
    : "none";
  const strategy: PortalStrategy = input.strategy === "playwright_dom" ? "playwright_dom" : "api_replay";
  const encryptedPassword = input.loginPassword ? encryptVaultSecret(input.loginPassword) : null;
  const rawInterval = Number(input.exploreIntervalMinutes ?? 360);
  const exploreIntervalMinutes = Number.isFinite(rawInterval) && rawInterval > 0 ? Math.max(15, Math.min(10080, Math.round(rawInterval))) : 360;
  const id = crypto.randomUUID();
  const now = Date.now();

  await pool.execute(
    `INSERT INTO co_portal_credentials
      (id, owner_username, user_portal_id, portal_key, display_name, login_url, explore_url, auth_type, username, encrypted_password, strategy, title_keywords_json, location_keywords_json, health_status, enabled, explore_interval_minutes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      owner,
      linkedUserPortal.id,
      portalKey,
      displayName,
      loginUrl,
      exploreCheck.url,
      authType,
      String(input.loginUsername || "").trim().slice(0, 180),
      encryptedPassword,
      strategy,
      JSON.stringify(cleanKeywordList(input.titleKeywords)),
      JSON.stringify(cleanKeywordList(input.locationKeywords)),
      "STALE",
      input.enabled === false ? 0 : 1,
      exploreIntervalMinutes,
      now,
      now,
    ],
  );

  await pool.execute(
    `INSERT INTO co_portal_sessions (portal_id, owner_username, consecutive_failures, jobs_found_last_run, updated_at)
     VALUES (?, ?, 0, 0, ?)`,
    [id, owner, now],
  );

  await logVaultTraffic({
    username: owner,
    ip,
    method: "POST",
    path: "/api/portals/vault",
    status: 201,
    detail: `created portal credential key=${portalKey}`,
  });

  const created = await getPortalCredentialById(owner, id);
  if (!created) throw new Error("Failed to load created portal credential");
  return created;
}

export async function updatePortalCredential(
  username: string,
  id: string,
  input: {
    displayName?: string;
    loginUrl?: string;
    exploreUrl?: string;
    authType?: PortalAuthType;
    loginUsername?: string;
    loginPassword?: string;
    strategy?: PortalStrategy;
    titleKeywords?: string[];
    locationKeywords?: string[];
    enabled?: boolean;
    exploreIntervalMinutes?: number;
  },
  ip = "-",
): Promise<PortalCredentialPublic | null> {
  if (!isMysqlEnabled()) throw new Error("MySQL is required for portal vault");
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT * FROM co_portal_credentials WHERE id = ? AND owner_username = ? LIMIT 1`,
    [id, owner],
  );
  const existing = Array.isArray(rows) && rows.length > 0 ? (rows[0] as PortalCredentialRow) : null;
  if (!existing) return null;

  let exploreUrl = existing.explore_url;
  if (input.exploreUrl !== undefined) {
    const check = validateSafeExternalUrl(input.exploreUrl, { allowPrivate: allowPrivateUrls() });
    if (!check.ok) throw new Error(`Invalid exploreUrl: ${check.error}`);
    exploreUrl = check.url;
  }
  let loginUrl = existing.login_url;
  if (input.loginUrl !== undefined) {
    if (!String(input.loginUrl).trim()) {
      loginUrl = "";
    } else {
      const check = validateSafeExternalUrl(input.loginUrl, { allowPrivate: allowPrivateUrls() });
      if (!check.ok) throw new Error(`Invalid loginUrl: ${check.error}`);
      loginUrl = check.url;
    }
  }
  const encryptedPassword =
    input.loginPassword !== undefined && String(input.loginPassword).trim()
      ? encryptVaultSecret(String(input.loginPassword))
      : existing.encrypted_password;
  const now = Date.now();
  await pool.execute(
    `UPDATE co_portal_credentials
     SET display_name = ?, login_url = ?, explore_url = ?, auth_type = ?, username = ?, encrypted_password = ?, strategy = ?, title_keywords_json = ?, location_keywords_json = ?, enabled = ?, explore_interval_minutes = ?, updated_at = ?
     WHERE id = ? AND owner_username = ?`,
    [
      input.displayName !== undefined ? String(input.displayName).trim().slice(0, 120) : existing.display_name,
      loginUrl,
      exploreUrl,
      input.authType && ["none", "form_login", "cookie_import", "bearer_token"].includes(input.authType) ? input.authType : existing.auth_type,
      input.loginUsername !== undefined ? String(input.loginUsername).trim().slice(0, 180) : existing.username,
      encryptedPassword,
      input.strategy === "playwright_dom" ? "playwright_dom" : input.strategy === "api_replay" ? "api_replay" : existing.strategy,
      input.titleKeywords !== undefined ? JSON.stringify(cleanKeywordList(input.titleKeywords)) : existing.title_keywords_json,
      input.locationKeywords !== undefined ? JSON.stringify(cleanKeywordList(input.locationKeywords)) : existing.location_keywords_json,
      input.enabled !== undefined ? (input.enabled ? 1 : 0) : existing.enabled,
      input.exploreIntervalMinutes !== undefined ? Math.max(15, Math.min(10080, Math.round(Number(input.exploreIntervalMinutes) || 360))) : Number(existing.explore_interval_minutes ?? 360),
      now,
      id,
      owner,
    ],
  );

  await logVaultTraffic({
    username: owner,
    ip,
    method: "PATCH",
    path: `/api/portals/vault/${id}`,
    status: 200,
    detail: `updated portal credential key=${existing.portal_key}`,
  });

  return getPortalCredentialById(owner, id);
}

export async function deletePortalCredential(username: string, id: string, ip = "-"): Promise<boolean> {
  if (!isMysqlEnabled()) return false;
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const pool = getMysqlPool();
  await pool.execute(`DELETE FROM co_portal_sessions WHERE portal_id = ? AND owner_username = ?`, [id, owner]);
  const [res] = await pool.execute(`DELETE FROM co_portal_credentials WHERE id = ? AND owner_username = ?`, [id, owner]);
  const affected = Number((res as { affectedRows?: number }).affectedRows || 0);
  await logVaultTraffic({
    username: owner,
    ip,
    method: "DELETE",
    path: `/api/portals/vault/${id}`,
    status: affected > 0 ? 200 : 404,
    detail: `deleted portal credential id=${id} affected=${affected}`,
  });
  return affected > 0;
}

export async function importPortalStorageState(
  username: string,
  portalId: string,
  rawJson: string,
  ip = "-",
): Promise<PortalCredentialPublic> {
  if (!isMysqlEnabled()) throw new Error("MySQL is required for portal vault");
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const pool = getMysqlPool();
  const [credRows] = await pool.query(
    `SELECT * FROM co_portal_credentials WHERE id = ? AND owner_username = ? LIMIT 1`,
    [portalId, owner],
  );
  const cred = Array.isArray(credRows) && credRows.length > 0 ? (credRows[0] as PortalCredentialRow) : null;
  if (!cred) throw new Error("Portal credential not found");

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("storageState must be valid JSON");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("storageState must be a JSON object");
  }

  const [sessRows] = await pool.query(
    `SELECT * FROM co_portal_sessions WHERE portal_id = ? AND owner_username = ? LIMIT 1`,
    [portalId, owner],
  );
  const prevSess = Array.isArray(sessRows) && sessRows.length > 0 ? (sessRows[0] as PortalSessionRow) : null;
  const previousSnapshot = prevSess
    ? JSON.stringify({
        fieldMapping: safeJsonParse(prevSess.field_mapping_json, {}),
        headersTemplate: safeJsonParse(prevSess.headers_template_json, {}),
        capturedEndpoints: safeJsonParse(prevSess.captured_endpoints_json, []),
      })
    : null;

  const encryptedState = encryptVaultSecret(JSON.stringify(parsed));
  const now = Date.now();
  const expiresAt = now + 7 * 24 * 60 * 60 * 1000;

  await pool.execute(
    `INSERT INTO co_portal_sessions
      (portal_id, owner_username, encrypted_storage_state, previous_config_json, expires_at, last_login_at, last_verified_at, last_error_type, last_error_message, consecutive_failures, cooldown_until, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0, NULL, ?)
     ON DUPLICATE KEY UPDATE
       encrypted_storage_state = VALUES(encrypted_storage_state),
       previous_config_json = COALESCE(VALUES(previous_config_json), previous_config_json),
       expires_at = VALUES(expires_at),
       last_login_at = VALUES(last_login_at),
       last_verified_at = VALUES(last_verified_at),
       last_error_type = NULL,
       last_error_message = NULL,
       consecutive_failures = 0,
       cooldown_until = NULL,
       updated_at = VALUES(updated_at)`,
    [portalId, owner, encryptedState, previousSnapshot, expiresAt, now, now, now],
  );
  await pool.execute(
    `UPDATE co_portal_credentials SET health_status = 'HEALTHY', updated_at = ? WHERE id = ? AND owner_username = ?`,
    [now, portalId, owner],
  );

  await logVaultTraffic({
    username: owner,
    ip,
    method: "POST",
    path: `/api/portals/vault/${portalId}/action`,
    status: 200,
    detail: `import_storage_state key=${cred.portal_key}`,
  });

  const updated = await getPortalCredentialById(owner, portalId);
  if (!updated) throw new Error("Failed to reload portal credential");
  return updated;
}

export async function rollbackPortalSessionConfig(username: string, portalId: string, ip = "-"): Promise<PortalCredentialPublic> {
  if (!isMysqlEnabled()) throw new Error("MySQL is required for portal vault");
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const pool = getMysqlPool();
  const [sessRows] = await pool.query(
    `SELECT * FROM co_portal_sessions WHERE portal_id = ? AND owner_username = ? LIMIT 1`,
    [portalId, owner],
  );
  const sess = Array.isArray(sessRows) && sessRows.length > 0 ? (sessRows[0] as PortalSessionRow) : null;
  if (!sess || !sess.previous_config_json) {
    throw new Error("No previous configuration snapshot available to rollback");
  }
  const prev = safeJsonParse<{ fieldMapping?: FieldMapping; headersTemplate?: Record<string, string>; capturedEndpoints?: string[] }>(
    sess.previous_config_json,
    {},
  );
  const now = Date.now();
  await pool.execute(
    `UPDATE co_portal_sessions
     SET field_mapping_json = ?, headers_template_json = ?, captured_endpoints_json = ?, consecutive_failures = 0, cooldown_until = NULL, last_error_type = NULL, last_error_message = NULL, updated_at = ?
     WHERE portal_id = ? AND owner_username = ?`,
    [
      JSON.stringify(prev.fieldMapping || {}),
      JSON.stringify(prev.headersTemplate || {}),
      JSON.stringify(prev.capturedEndpoints || []),
      now,
      portalId,
      owner,
    ],
  );
  await pool.execute(
    `UPDATE co_portal_credentials SET health_status = 'STALE', updated_at = ? WHERE id = ? AND owner_username = ?`,
    [now, portalId, owner],
  );
  await logVaultTraffic({
    username: owner,
    ip,
    method: "POST",
    path: `/api/portals/vault/${portalId}/action`,
    status: 200,
    detail: `rollback_config portalId=${portalId}`,
  });
  const updated = await getPortalCredentialById(owner, portalId);
  if (!updated) throw new Error("Portal credential not found");
  return updated;
}

export async function resetPortalCircuitBreaker(username: string, portalId: string, ip = "-"): Promise<PortalCredentialPublic> {
  if (!isMysqlEnabled()) throw new Error("MySQL is required for portal vault");
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const pool = getMysqlPool();
  const now = Date.now();
  await pool.execute(
    `UPDATE co_portal_sessions SET consecutive_failures = 0, cooldown_until = NULL, last_error_type = NULL, last_error_message = NULL, updated_at = ? WHERE portal_id = ? AND owner_username = ?`,
    [now, portalId, owner],
  );
  await pool.execute(
    `UPDATE co_portal_credentials SET health_status = 'STALE', updated_at = ? WHERE id = ? AND owner_username = ?`,
    [now, portalId, owner],
  );
  await logVaultTraffic({
    username: owner,
    ip,
    method: "POST",
    path: `/api/portals/vault/${portalId}/action`,
    status: 200,
    detail: `reset_circuit portalId=${portalId}`,
  });
  const updated = await getPortalCredentialById(owner, portalId);
  if (!updated) throw new Error("Portal credential not found");
  return updated;
}

function buildCookieHeaderFromStorageState(storageStateRaw: string): string {
  if (!storageStateRaw) return "";
  const parsed = safeJsonParse<{ cookies?: Array<{ name?: string; value?: string }> }>(storageStateRaw, {});
  if (!Array.isArray(parsed.cookies)) return "";
  return parsed.cookies
    .filter((c) => c && c.name && c.value !== undefined)
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
}

function extractJobsFromPayload(raw: unknown, mapping: FieldMapping, fallbackCompany: string): Array<Record<string, unknown>> {
  const source = mapping.itemsPath ? getByPath(raw, mapping.itemsPath) : raw;
  const list = Array.isArray(source)
    ? source
    : Array.isArray((source as Record<string, unknown> | null)?.data)
      ? ((source as Record<string, unknown>).data as unknown[])
      : Array.isArray((source as Record<string, unknown> | null)?.jobs)
        ? ((source as Record<string, unknown>).jobs as unknown[])
        : Array.isArray((source as Record<string, unknown> | null)?.results)
          ? ((source as Record<string, unknown>).results as unknown[])
          : [];
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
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

function matchesKeywordFilter(job: { title: string; location: string }, titleKeywords: string[], locationKeywords: string[]): boolean {
  const titleLower = job.title.toLowerCase();
  const locLower = job.location.toLowerCase();
  const titleOk = titleKeywords.length === 0 || titleKeywords.some((k) => titleLower.includes(k.toLowerCase()));
  const locOk = locationKeywords.length === 0 || locationKeywords.some((k) => locLower.includes(k.toLowerCase()));
  return titleOk && locOk;
}

async function enqueueEvaluateJobMysql(owner: string, portalKey: string, job: { title: string; company: string; location: string; applyUrl: string; description: string; jobHash: string }): Promise<string> {
  const pool = getMysqlPool();
  const queueId = crypto.randomUUID();
  const now = Date.now();
  await pool.execute(
    `INSERT INTO co_job_queue (id, job_id, username, status, attempts, max_attempts, available_at, created_at)
     VALUES (?, ?, ?, 'pending', 0, 2, ?, ?)`,
    [queueId, `eval:${portalKey}:${job.jobHash.slice(0, 16)}`, owner, now, new Date(now).toISOString()],
  );
  return queueId;
}

export async function runPortalExploreCycle(
  username: string,
  portalId: string,
  options: { mode?: "explore" | "analyze"; ip?: string; forceBypassCooldown?: boolean } = {},
): Promise<{
  ok: boolean;
  mode: "explore" | "analyze";
  portalKey: string;
  extractedCount: number;
  filteredCount: number;
  skippedInternalDedup: number;
  skippedBackofficeDedup: number;
  queuedForEvaluation: number;
  backofficeDeferred: number;
  errorType?: string;
  errorMessage?: string;
}> {
  if (!isMysqlEnabled()) throw new Error("MySQL is required for portal vault");
  await ensureMysqlSchema();
  const owner = normalizeOwner(username);
  const mode = options.mode === "analyze" ? "analyze" : "explore";
  const ip = options.ip || "-";
  const pool = getMysqlPool();

  const [credRows] = await pool.query(
    `SELECT * FROM co_portal_credentials WHERE id = ? AND owner_username = ? LIMIT 1`,
    [portalId, owner],
  );
  const cred = Array.isArray(credRows) && credRows.length > 0 ? (credRows[0] as PortalCredentialRow) : null;
  if (!cred) throw new Error("Portal credential not found");

  const [sessRows] = await pool.query(
    `SELECT * FROM co_portal_sessions WHERE portal_id = ? AND owner_username = ? LIMIT 1`,
    [portalId, owner],
  );
  const sess = Array.isArray(sessRows) && sessRows.length > 0 ? (sessRows[0] as PortalSessionRow) : null;
  const now = Date.now();

  if (!cred.enabled) {
    return {
      ok: false,
      mode,
      portalKey: cred.portal_key,
      extractedCount: 0,
      filteredCount: 0,
      skippedInternalDedup: 0,
      skippedBackofficeDedup: 0,
      queuedForEvaluation: 0,
      backofficeDeferred: 0,
      errorType: "DISABLED",
      errorMessage: "Portal credential is disabled",
    };
  }

  if (!options.forceBypassCooldown && sess?.cooldown_until && Number(sess.cooldown_until) > now) {
    await logVaultTraffic({
      username: owner,
      ip,
      method: "POST",
      path: `/api/portals/vault/${portalId}/action`,
      status: 429,
      detail: `portal_cooldown_skip key=${cred.portal_key}`,
    });
    return {
      ok: false,
      mode,
      portalKey: cred.portal_key,
      extractedCount: 0,
      filteredCount: 0,
      skippedInternalDedup: 0,
      skippedBackofficeDedup: 0,
      queuedForEvaluation: 0,
      backofficeDeferred: 0,
      errorType: "COOLDOWN",
      errorMessage: "Portal is in circuit-breaker cooldown",
    };
  }

  const exploreCheck = validateSafeExternalUrl(cred.explore_url, { allowPrivate: allowPrivateUrls() });
  if (!exploreCheck.ok) {
    await reportAutomationError({
      username: owner,
      source: `portal-${mode}`,
      path: cred.explore_url,
      status: 400,
      portalId,
      portalKey: cred.portal_key,
      errorType: "SSRF_BLOCKED",
      error: new Error(exploreCheck.error),
      ip,
    });
    return {
      ok: false,
      mode,
      portalKey: cred.portal_key,
      extractedCount: 0,
      filteredCount: 0,
      skippedInternalDedup: 0,
      skippedBackofficeDedup: 0,
      queuedForEvaluation: 0,
      backofficeDeferred: 0,
      errorType: "SSRF_BLOCKED",
      errorMessage: exploreCheck.error,
    };
  }

  const decryptedState = safeDecryptOptional(sess?.encrypted_storage_state);
  const cookieHeader = buildCookieHeaderFromStorageState(decryptedState);
  const headersTemplate = safeJsonParse<Record<string, string>>(sess?.headers_template_json, {});
  const fieldMapping = safeJsonParse<FieldMapping>(sess?.field_mapping_json, {});
  const titleKeywords = safeJsonParse<string[]>(cred.title_keywords_json, []);
  const locationKeywords = safeJsonParse<string[]>(cred.location_keywords_json, []);

  const headers: Record<string, string> = {
    accept: "application/json",
    "user-agent": "career-ops-portal-explorer/0.127.0",
    ...headersTemplate,
  };
  if (cookieHeader) headers.cookie = cookieHeader;

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(exploreCheck.url, { method: "GET", headers, signal: controller.signal });
    const rawText = await res.text();
    const durationMs = Date.now() - startedAt;

    if (!res.ok) {
      const classified = classifyPortalError({
        status: res.status,
        url: res.url || exploreCheck.url,
        loginUrl: cred.login_url,
        bodyText: rawText.slice(0, 1500),
      });
      const failures = Number(sess?.consecutive_failures || 0) + 1;
      const shouldRetryHint = classified.shouldRelogin && failures <= MAX_AUTO_RELOGIN_ATTEMPTS;
      const cooldownUntil = Date.now() + classified.cooldownMs;

      await pool.execute(
        `UPDATE co_portal_sessions
         SET last_error_type = ?, last_error_message = ?, consecutive_failures = ?, cooldown_until = ?, updated_at = ?
         WHERE portal_id = ? AND owner_username = ?`,
        [
          classified.type,
          redactSecrets(`HTTP ${res.status}: ${rawText.slice(0, 300)}`),
          failures,
          cooldownUntil,
          Date.now(),
          portalId,
          owner,
        ],
      );
      await pool.execute(
        `UPDATE co_portal_credentials SET health_status = ?, updated_at = ? WHERE id = ? AND owner_username = ?`,
        [classified.nextHealthStatus, Date.now(), portalId, owner],
      );
      await logVaultTraffic({
        username: owner,
        ip,
        method: "POST",
        path: `/api/portals/vault/${portalId}/action`,
        status: res.status,
        detail: `${mode}_failed key=${cred.portal_key} type=${classified.type} retryHint=${shouldRetryHint}`,
        durationMs,
      });
      await reportAutomationError({
        username: owner,
        source: `portal-${mode}`,
        path: exploreCheck.url,
        status: res.status,
        portalId,
        portalKey: cred.portal_key,
        errorType: classified.type,
        error: new Error(`Portal ${cred.portal_key} returned HTTP ${res.status}`),
        ip,
        context: { consecutiveFailures: failures, shouldRelogin: shouldRetryHint },
      });
      return {
        ok: false,
        mode,
        portalKey: cred.portal_key,
        extractedCount: 0,
        filteredCount: 0,
        skippedInternalDedup: 0,
        skippedBackofficeDedup: 0,
        queuedForEvaluation: 0,
        backofficeDeferred: 0,
        errorType: classified.type,
        errorMessage: `HTTP ${res.status} (${classified.type})`,
      };
    }

    const contentType = res.headers?.get?.("content-type") || "";
    let extracted: unknown[] = [];
    let parsedAny = false;
    try {
      const adapted = parseViaPortalAdapters({
        portalKey: cred.portal_key,
        baseUrl: res.url || exploreCheck.url,
        rawText,
        contentType,
        fieldMapping,
        fallbackCompany: cred.display_name,
      });
      extracted = adapted.jobs;
      parsedAny = extracted.length > 0;
    } catch {
      extracted = [];
    }
    if (!parsedAny) {
      try {
        const payload = JSON.parse(rawText);
        extracted = extractJobsFromPayload(payload, fieldMapping, cred.display_name);
        parsedAny = true;
      } catch {
        const classified = classifyPortalError({
          status: res.status,
          url: res.url || exploreCheck.url,
          loginUrl: cred.login_url,
          bodyText: rawText.slice(0, 1500),
          errorMessage: "non-json html returned zero matching job postings",
        });
        await pool.execute(
          `UPDATE co_portal_sessions
           SET last_error_type = ?, last_error_message = ?, consecutive_failures = consecutive_failures + 1, cooldown_until = ?, updated_at = ?
           WHERE portal_id = ? AND owner_username = ?`,
          [classified.type, redactSecrets("HTML response contained 0 parseable jobs (JSON-LD/links); check Explore URL or use Playwright DOM analyze"), Date.now() + classified.cooldownMs, Date.now(), portalId, owner],
        );
        await pool.execute(
          `UPDATE co_portal_credentials SET health_status = ?, updated_at = ? WHERE id = ? AND owner_username = ?`,
          [classified.nextHealthStatus, Date.now(), portalId, owner],
        );
        await reportAutomationError({
          username: owner,
          source: `portal-${mode}`,
          path: exploreCheck.url,
          status: 422,
          portalId,
          portalKey: cred.portal_key,
          errorType: classified.type,
          error: new Error("HTML/non-JSON response yielded 0 parseable jobs after adapter fallback"),
          ip,
        });
        return {
          ok: false,
          mode,
          portalKey: cred.portal_key,
          extractedCount: 0,
          filteredCount: 0,
          skippedInternalDedup: 0,
          skippedBackofficeDedup: 0,
          queuedForEvaluation: 0,
          backofficeDeferred: 0,
          errorType: classified.type,
          errorMessage: "HTML page returned 0 parseable jobs; verify Explore URL or Playwright DOM analyze",
        };
      }
    }
    const validated = validateExtractedJobs(extracted);
    if (!validated.valid) {
      await pool.execute(
        `UPDATE co_portal_sessions
         SET last_error_type = 'SCHEMA_CHANGED', last_error_message = ?, consecutive_failures = consecutive_failures + 1, updated_at = ?
         WHERE portal_id = ? AND owner_username = ?`,
        [validated.reason || "schema mismatch", Date.now(), portalId, owner],
      );
      await pool.execute(
        `UPDATE co_portal_credentials SET health_status = 'NEEDS_REANALYZE', updated_at = ? WHERE id = ? AND owner_username = ?`,
        [Date.now(), portalId, owner],
      );
      await reportAutomationError({
        username: owner,
        source: `portal-${mode}`,
        path: exploreCheck.url,
        status: 422,
        portalId,
        portalKey: cred.portal_key,
        errorType: "SCHEMA_CHANGED",
        error: new Error(validated.reason || "No valid jobs matched required schema"),
        ip,
      });
      return {
        ok: false,
        mode,
        portalKey: cred.portal_key,
        extractedCount: extracted.length,
        filteredCount: 0,
        skippedInternalDedup: 0,
        skippedBackofficeDedup: 0,
        queuedForEvaluation: 0,
        backofficeDeferred: 0,
        errorType: "SCHEMA_CHANGED",
        errorMessage: validated.reason || "schema mismatch",
      };
    }

    const prevSnapshot = JSON.stringify({
      fieldMapping,
      headersTemplate,
      capturedEndpoints: safeJsonParse(sess?.captured_endpoints_json, []),
    });
    const sanitizedFixture = JSON.stringify(sanitizeMockFixture(validated.jobs.slice(0, 3)));

    let filteredCount = 0;
    let skippedInternalDedup = 0;
    let skippedBackofficeDedup = 0;
    let queuedForEvaluation = 0;
    let backofficeDeferred = 0;

    for (const job of validated.jobs) {
      if (!matchesKeywordFilter(job, titleKeywords, locationKeywords)) continue;
      filteredCount += 1;
      const jobHash = computeJobHash({ applyUrl: job.applyUrl, company: job.company, title: job.title });

      const [existingRows] = await pool.query(
        `SELECT id FROM co_portal_discovered_jobs WHERE owner_username = ? AND job_hash = ? LIMIT 1`,
        [owner, jobHash],
      );
      if (Array.isArray(existingRows) && existingRows.length > 0) {
        skippedInternalDedup += 1;
        continue;
      }

      const backofficeStatus = await checkExternalBackofficeJobExists({
        username: owner,
        jobHash,
        applyUrl: job.applyUrl,
        company: job.company,
        title: job.title,
        ip,
      });

      if (backofficeStatus === "FOUND") {
        skippedBackofficeDedup += 1;
        await pool.execute(
          `INSERT INTO co_portal_discovered_jobs
            (id, owner_username, portal_id, portal_key, job_hash, title, company, location, apply_url, description_text, internal_status, backoffice_check_status, webhook_status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DUPLICATE_BACKOFFICE', 'FOUND', 'SKIPPED', ?, ?)`,
          [crypto.randomUUID(), owner, portalId, cred.portal_key, jobHash, job.title, job.company, job.location, job.applyUrl, job.description, Date.now(), Date.now()],
        );
        continue;
      }

      if (backofficeStatus === "DEFERRED") {
        backofficeDeferred += 1;
      }

      const evalQueueId = await enqueueEvaluateJobMysql(owner, cred.portal_key, { ...job, jobHash });
      queuedForEvaluation += 1;
      const discoveredId = crypto.randomUUID();
      await pool.execute(
        `INSERT INTO co_portal_discovered_jobs
          (id, owner_username, portal_id, portal_key, job_hash, title, company, location, apply_url, description_text, internal_status, backoffice_check_status, evaluate_queue_id, webhook_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED_EVALUATE', ?, ?, 'PENDING', ?, ?)`,
        [
          discoveredId,
          owner,
          portalId,
          cred.portal_key,
          jobHash,
          job.title,
          job.company,
          job.location,
          job.applyUrl,
          job.description,
          backofficeStatus,
          evalQueueId,
          Date.now(),
          Date.now(),
        ],
      );

      const whRes = await dispatchBackofficeWebhook({
        username: owner,
        event: "job_discovered",
        ip,
        payload: {
          discoveredId,
          portalKey: cred.portal_key,
          jobHash,
          title: job.title,
          company: job.company,
          location: job.location,
          applyUrl: job.applyUrl,
          backofficeCheckStatus: backofficeStatus,
          evaluateQueueId: evalQueueId,
          status: "PENDING_REVIEW",
        },
      });
      await pool.execute(
        `UPDATE co_portal_discovered_jobs SET webhook_status = ?, updated_at = ? WHERE id = ? AND owner_username = ?`,
        [whRes.sent ? "SENT" : whRes.skippedReason ? "SKIPPED" : "FAILED", Date.now(), discoveredId, owner],
      );
    }

    const doneAt = Date.now();
    await pool.execute(
      `UPDATE co_portal_sessions
       SET previous_config_json = ?, mock_fixture_json = ?, last_verified_at = ?, last_error_type = NULL, last_error_message = NULL, consecutive_failures = 0, cooldown_until = NULL, jobs_found_last_run = ?, updated_at = ?
       WHERE portal_id = ? AND owner_username = ?`,
      [prevSnapshot, sanitizedFixture, doneAt, validated.jobs.length, doneAt, portalId, owner],
    );
    await pool.execute(
      `UPDATE co_portal_credentials SET health_status = 'HEALTHY', last_success_at = ?, next_explore_at = ?, updated_at = ? WHERE id = ? AND owner_username = ?`,
      [doneAt, doneAt + Math.max(15, Math.min(10080, Number(cred.explore_interval_minutes ?? 360))) * 60_000, doneAt, portalId, owner],
    );

    await logVaultTraffic({
      username: owner,
      ip,
      method: "POST",
      path: `/api/portals/vault/${portalId}/action`,
      status: 200,
      detail: `${mode}_ok key=${cred.portal_key} found=${validated.jobs.length} queued=${queuedForEvaluation} dupInt=${skippedInternalDedup} dupBo=${skippedBackofficeDedup}`,
      durationMs,
    });

    return {
      ok: true,
      mode,
      portalKey: cred.portal_key,
      extractedCount: validated.jobs.length,
      filteredCount,
      skippedInternalDedup,
      skippedBackofficeDedup,
      queuedForEvaluation,
      backofficeDeferred,
    };
  } catch (err) {
    const classified = classifyPortalError({
      errorMessage: err instanceof Error ? err.message : String(err),
      loginUrl: cred.login_url,
    });
    const failures = Number(sess?.consecutive_failures || 0) + 1;
    await pool.execute(
      `UPDATE co_portal_sessions
       SET last_error_type = ?, last_error_message = ?, consecutive_failures = ?, cooldown_until = ?, updated_at = ?
       WHERE portal_id = ? AND owner_username = ?`,
      [classified.type, redactSecrets(err instanceof Error ? err.message : String(err)).slice(0, 300), failures, Date.now() + classified.cooldownMs, Date.now(), portalId, owner],
    );
    await pool.execute(
      `UPDATE co_portal_credentials SET health_status = ?, updated_at = ? WHERE id = ? AND owner_username = ?`,
      [classified.nextHealthStatus, Date.now(), portalId, owner],
    );
    await reportAutomationError({
      username: owner,
      source: `portal-${mode}`,
      path: exploreCheck.url,
      status: 500,
      portalId,
      portalKey: cred.portal_key,
      errorType: classified.type,
      error: err,
      ip,
      context: { consecutiveFailures: failures },
    });
    return {
      ok: false,
      mode,
      portalKey: cred.portal_key,
      extractedCount: 0,
      filteredCount: 0,
      skippedInternalDedup: 0,
      skippedBackofficeDedup: 0,
      queuedForEvaluation: 0,
      backofficeDeferred: 0,
      errorType: classified.type,
      errorMessage: redactSecrets(err instanceof Error ? err.message : String(err)),
    };
  } finally {
    clearTimeout(timer);
  }
}

export type PortalProbeStatus =
  | "API_READY"
  | "HTML_READY"
  | "JS_RENDER_ONLY"
  | "NEEDS_AUTH"
  | "BLOCKED_BY_SITE"
  | "ERROR";

export type PortalProbeResult = {
  ok: boolean;
  status: PortalProbeStatus;
  portalKey: string;
  targetUrl: string;
  httpStatus: number | null;
  contentType: string;
  adapterUsed: string | null;
  jobsFound: number;
  samples: Array<{ title: string; applyUrl: string }>;
  recommendedStrategy: PortalStrategy | null;
  message: string;
};

export async function probePortalUrl(
  ownerUsername: string,
  portalId: string,
  ip = "-",
): Promise<PortalProbeResult> {
  const startedAt = Date.now();
  const owner = normalizeOwner(ownerUsername);
  await ensureMysqlSchema();
  const pool = getMysqlPool();

  const [rows] = await pool.query(
    `SELECT c.*, s.encrypted_storage_state, s.headers_template_json, s.field_mapping_json
     FROM co_portal_credentials c
     LEFT JOIN co_portal_sessions s ON s.portal_id = c.id AND s.owner_username = c.owner_username
     WHERE c.id = ? AND c.owner_username = ?
     LIMIT 1`,
    [portalId, owner],
  );
  const cred = (rows as Array<PortalCredentialRow & Partial<PortalSessionRow>>)[0];
  if (!cred) throw new Error("Portal credential not found");

  const exploreCheck = validateSafeExternalUrl(cred.explore_url);
  if (!exploreCheck.ok) {
    return {
      ok: false,
      status: "ERROR",
      portalKey: cred.portal_key,
      targetUrl: cred.explore_url,
      httpStatus: null,
      contentType: "",
      adapterUsed: null,
      jobsFound: 0,
      samples: [],
      recommendedStrategy: null,
      message: `Invalid Explore URL: ${exploreCheck.error}`,
    };
  }

  let fieldMapping: Record<string, unknown> = {};
  try {
    fieldMapping = cred.field_mapping_json ? JSON.parse(String(cred.field_mapping_json)) : {};
  } catch {
    fieldMapping = {};
  }

  const headers: Record<string, string> = {
    accept: "application/json, text/html;q=0.9, */*;q=0.8",
    "user-agent": "career-ops-portal-probe/0.133.0",
  };
  if (cred.encrypted_storage_state) {
    try {
      const storageStateRaw = decryptVaultSecret(cred.encrypted_storage_state);
      const parsedState = JSON.parse(storageStateRaw) as { cookies?: Array<{ name?: string; value?: string; domain?: string }> };
      const targetHost = new URL(exploreCheck.url).hostname.toLowerCase();
      const cookiePairs = (Array.isArray(parsedState.cookies) ? parsedState.cookies : [])
        .filter((c) => {
          const dom = String(c.domain || "").replace(/^\./, "").toLowerCase();
          return Boolean(c.name && c.value !== undefined && (!dom || targetHost === dom || targetHost.endsWith(`.${dom}`)));
        })
        .map((c) => `${c.name}=${c.value}`);
      if (cookiePairs.length > 0) headers.cookie = cookiePairs.join("; ");
    } catch {
      // Ignore invalid cached cookie state during read-only probe
    }
  }

  let result: PortalProbeResult;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(exploreCheck.url, {
      method: "GET",
      headers,
      redirect: "follow",
      signal: controller.signal,
    });
    const finalUrl = res.url || exploreCheck.url;
    const contentType = res.headers?.get?.("content-type") || "";
    const rawText = await res.text();
    const lowerBody = rawText.slice(0, 2000).toLowerCase();

    const redirectedToLogin = (() => {
      try {
        const loginPath = cred.login_url ? new URL(cred.login_url).pathname.toLowerCase() : "";
        const finalPath = new URL(finalUrl).pathname.toLowerCase();
        return /\/(login|signin|sign-in|auth)(\/|$)/.test(finalPath) || (loginPath.length > 1 && finalPath === loginPath && !exploreCheck.url.includes(finalPath));
      } catch {
        return false;
      }
    })();

    const looksBlocked =
      res.status === 403 ||
      res.status === 429 ||
      /imunify360|access denied|firewall|captcha|incapsula|_incapsula_resource|attention required|just a moment/i.test(lowerBody);

    if (looksBlocked) {
      result = {
        ok: false,
        status: "BLOCKED_BY_SITE",
        portalKey: cred.portal_key,
        targetUrl: finalUrl,
        httpStatus: res.status,
        contentType,
        adapterUsed: null,
        jobsFound: 0,
        samples: [],
        recommendedStrategy: null,
        message: `HTTP ${res.status}: Site blocks automated requests from this server. Use official alternatives (email job alerts, public ATS/RSS feed, API/IP whitelisting, or manual check).`,
      };
    } else if (res.status === 401 || redirectedToLogin) {
      result = {
        ok: false,
        status: "NEEDS_AUTH",
        portalKey: cred.portal_key,
        targetUrl: finalUrl,
        httpStatus: res.status,
        contentType,
        adapterUsed: null,
        jobsFound: 0,
        samples: [],
        recommendedStrategy: "playwright_dom",
        message: "Portal requires authentication. Sign in with your own account in a browser and import storageState JSON via Import state.",
      };
    } else if (!res.ok) {
      result = {
        ok: false,
        status: "ERROR",
        portalKey: cred.portal_key,
        targetUrl: finalUrl,
        httpStatus: res.status,
        contentType,
        adapterUsed: null,
        jobsFound: 0,
        samples: [],
        recommendedStrategy: null,
        message: `HTTP ${res.status} returned from portal URL.`,
      };
    } else {
      let adaptedJobs: ValidatedJob[] = [];
      let adapterUsed: string | null = null;
      try {
        const adapted = parseViaPortalAdapters({
          portalKey: cred.portal_key,
          baseUrl: finalUrl,
          rawText,
          contentType,
          fieldMapping,
          fallbackCompany: cred.display_name,
        });
        adaptedJobs = adapted.jobs;
        adapterUsed = adapted.adapterUsed;
      } catch {
        adaptedJobs = [];
      }

      if (adaptedJobs.length > 0) {
        const isJson = contentType.includes("json") || rawText.trim().startsWith("{") || rawText.trim().startsWith("[");
        const samples = adaptedJobs.slice(0, 3).map((j) => ({
          title: String(j.title || "").slice(0, 120),
          applyUrl: String(j.applyUrl || ""),
        }));
        result = {
          ok: true,
          status: isJson ? "API_READY" : "HTML_READY",
          portalKey: cred.portal_key,
          targetUrl: finalUrl,
          httpStatus: res.status,
          contentType,
          adapterUsed,
          jobsFound: adaptedJobs.length,
          samples,
          recommendedStrategy: "api_replay",
          message: isJson
            ? `JSON API valid. Found ${adaptedJobs.length} job posting(s) via ${adapterUsed || "adapter"}.`
            : `Public HTML parsed. Found ${adaptedJobs.length} job posting(s) via ${adapterUsed || "JSON-LD/links"}.`,
        };
      } else {
        let pwNote = "";
        let pwJobs: ValidatedJob[] = [];
        let pwAdapter: string | null = null;
        let pwFinalUrl = finalUrl;
        let pwStatus: number | null = res.status;
        try {
          let parsedState: Record<string, unknown> | undefined;
          if (cred.encrypted_storage_state) {
            try {
              parsedState = JSON.parse(decryptVaultSecret(cred.encrypted_storage_state)) as Record<string, unknown>;
            } catch {
              parsedState = undefined;
            }
          }
          const rendered = (await renderPageWithPlaywrightRaw(finalUrl, {
            storageState: parsedState,
            timeoutMs: 15_000,
            userAgent: "career-ops-portal-probe/0.134.0",
          })) as { ok?: boolean; reason?: string | null; html?: string; finalUrl?: string; status?: number | null };
          if (rendered?.ok && rendered.html) {
            pwFinalUrl = rendered.finalUrl || finalUrl;
            pwStatus = rendered.status ?? res.status;
            const pwLower = rendered.html.slice(0, 2000).toLowerCase();
            if (pwStatus === 403 || pwStatus === 429 || /imunify360|access denied|firewall|captcha|incapsula/i.test(pwLower)) {
              pwNote = " Rendered page indicated site blocks automated requests.";
            } else {
              const pwParsed = parseViaPortalAdapters({
                portalKey: cred.portal_key,
                baseUrl: pwFinalUrl,
                rawText: rendered.html,
                contentType: "text/html",
                fieldMapping,
                fallbackCompany: cred.display_name,
              });
              pwJobs = pwParsed.jobs;
              pwAdapter = `playwright_dom:${pwParsed.adapterUsed}`;
            }
          } else if (rendered?.reason === "playwright_unavailable") {
            pwNote = " Playwright is not installed on this server.";
          }
        } catch {
          pwNote = " Playwright fallback failed.";
        }

        if (pwJobs.length > 0) {
          result = {
            ok: true,
            status: "HTML_READY",
            portalKey: cred.portal_key,
            targetUrl: pwFinalUrl,
            httpStatus: pwStatus,
            contentType: "text/html",
            adapterUsed: pwAdapter,
            jobsFound: pwJobs.length,
            samples: pwJobs.slice(0, 3).map((j) => ({
              title: String(j.title || "").slice(0, 120),
              applyUrl: String(j.applyUrl || ""),
            })),
            recommendedStrategy: "playwright_dom",
            message: `Rendered via Playwright DOM. Found ${pwJobs.length} job posting(s).`,
          };
        } else {
          result = {
            ok: false,
            status: "JS_RENDER_ONLY",
            portalKey: cred.portal_key,
            targetUrl: pwFinalUrl,
            httpStatus: pwStatus,
            contentType,
            adapterUsed,
            jobsFound: 0,
            samples: [],
            recommendedStrategy: "playwright_dom",
            message: `HTTP 200 returned 0 parseable jobs (JSON/JSON-LD/HTML links).${pwNote} Verify the listings URL.`,
          };
        }
      }
    }
  } catch (err) {
    result = {
      ok: false,
      status: "ERROR",
      portalKey: cred.portal_key,
      targetUrl: exploreCheck.url,
      httpStatus: null,
      contentType: "",
      adapterUsed: null,
      jobsFound: 0,
      samples: [],
      recommendedStrategy: null,
      message: redactSecrets(err instanceof Error ? err.message : String(err)).slice(0, 240),
    };
  } finally {
    clearTimeout(timer);
  }

  await logVaultTraffic({
    username: owner,
    ip,
    method: "POST",
    path: `/api/portals/vault/${portalId}/action`,
    status: result.ok ? 200 : 422,
    detail: `probe status=${result.status} http=${result.httpStatus ?? "-"} jobs=${result.jobsFound} key=${cred.portal_key}`,
    durationMs: Date.now() - startedAt,
  });

  return result;
}

export async function resolvePortalCookieHeader(
  ownerUsername: string,
  opts: { userPortalId?: string; url?: string } = {},
): Promise<string> {
  if (!isMysqlEnabled()) return "";
  const owner = String(ownerUsername || "").trim();
  if (!owner) return "";
  const userPortalId = String(opts.userPortalId || "").trim();
  const targetUrl = String(opts.url || "").trim().toLowerCase();
  try {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      `SELECT user_portal_id, login_url, explore_url, encrypted_storage_state
       FROM co_portal_credentials
       WHERE owner_username = ?
         AND enabled = 1
         AND encrypted_storage_state IS NOT NULL
         AND encrypted_storage_state <> ''
       ORDER BY updated_at DESC`,
      [owner],
    );
    const list = Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
    const targetOrigin = (() => {
      try {
        return targetUrl ? new URL(targetUrl).origin.toLowerCase() : "";
      } catch {
        return "";
      }
    })();
    const match = list.find((row) => {
      if (userPortalId && String(row.user_portal_id || "") === userPortalId) return true;
      if (!targetOrigin) return false;
      for (const field of [row.explore_url, row.login_url]) {
        try {
          const u = String(field || "").trim();
          if (u && new URL(u).origin.toLowerCase() === targetOrigin) return true;
        } catch {
          // ignore malformed stored URL
        }
      }
      return false;
    });
    if (!match) return "";
    const decryptedState = safeDecryptOptional(String(match.encrypted_storage_state || ""));
    return buildCookieHeaderFromStorageState(decryptedState);
  } catch {
    return "";
  }
}
