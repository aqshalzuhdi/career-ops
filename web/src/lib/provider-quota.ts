import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AiProviderEntry, ProviderQuotaConfig, ProviderQuotaUnit } from "@/lib/auth-rbac";
import type { AiUsageSummary } from "@/lib/ai-usage-ledger";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";

export type QuotaCacheStatus = "ok" | "unsupported" | "auth_error" | "error";

export interface NormalizedProviderQuota {
  providerId: string;
  providerName: string;
  apiFormat: string;
  sourceMode: string;
  status: QuotaCacheStatus;
  unit: ProviderQuotaUnit;
  total: number | null;
  used: number | null;
  remaining: number | null;
  percentUsed: number | null;
  resetAt: string | null;
  keyFingerprint: string | null;
  fetchedAt: string;
  expiresAt: string;
  cached: boolean;
  errorMessage?: string | null;
  rateLimit?: {
    requestsLimit?: number | null;
    requestsRemaining?: number | null;
    requestsReset?: string | null;
    tokensLimit?: number | null;
    tokensRemaining?: number | null;
    tokensReset?: string | null;
    last429At?: string | null;
  } | null;
}

const DEFAULT_CACHE_TTL_SEC = 180; // 3 menit
const ERROR_CACHE_TTL_SEC = 30;    // 30 detik agar tidak spam endpoint error
const DEFAULT_TIMEOUT_MS = 3000;

export function keyFingerprint(apiKey: string | undefined): string | null {
  const clean = String(apiKey || "").trim();
  if (!clean) return null;
  return crypto.createHash("sha256").update(clean).digest("hex").slice(0, 8);
}

/**
 * Validasi URL untuk mencegah SSRF ke host lokal / IP privat internal.
 */
export function isSafeQuotaUrl(rawUrl: string): boolean {
  const allowPrivate = process.env.ALLOW_PRIVATE_QUOTA_URLS === "1";
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  if (allowPrivate) return true;
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "[::1]" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }
  // Tolak rentang IP privat IPv4
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
  }
  return true;
}

/**
 * Mengambil nilai dari JSON berdasarkan dot-path atau daftar alias dipisah koma.
 * Contoh: "data.limit_remaining, remaining_tokens, remaininTokens"
 */
export function resolveJsonPath(obj: unknown, pathSpec: string | undefined): unknown {
  if (!obj || !pathSpec) return undefined;
  const candidates = pathSpec
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const candidate of candidates) {
    const parts = candidate.split(".").filter(Boolean);
    let cur: unknown = obj;
    let matched = true;
    for (const part of parts) {
      if (cur === null || cur === undefined || typeof cur !== "object") {
        matched = false;
        break;
      }
      if (Array.isArray(cur)) {
        const idx = Number(part);
        if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) {
          matched = false;
          break;
        }
        cur = cur[idx];
      } else {
        const rec = cur as Record<string, unknown>;
        if (!(part in rec)) {
          matched = false;
          break;
        }
        cur = rec[part];
      }
    }
    if (matched && cur !== undefined && cur !== null) return cur;
  }
  return undefined;
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function normalizeUnit(u: unknown): ProviderQuotaUnit {
  const s = String(u || "TOKENS").toUpperCase();
  if (s === "USD" || s === "IDR" || s === "CREDITS" || s === "TOKENS") return s;
  return "TOKENS";
}

function computeDerived(
  total: number | null,
  used: number | null,
  remaining: number | null,
): { total: number | null; used: number | null; remaining: number | null; percentUsed: number | null } {
  let t = total;
  let u = used;
  let r = remaining;
  if (t !== null && u !== null && r === null) r = Math.max(0, t - u);
  if (t !== null && r !== null && u === null) u = Math.max(0, t - r);
  if (u !== null && r !== null && t === null) t = u + r;
  const percentUsed =
    t !== null && t > 0 && u !== null ? Math.min(100, Math.max(0, Number(((u / t) * 100).toFixed(2)))) : null;
  return { total: t, used: u, remaining: r, percentUsed };
}

function localCacheFile(username: string): string {
  const safe = String(username || "local").replace(/[^a-zA-Z0-9._-]/g, "_") || "local";
  return path.join(resolveCodeRoot(process.cwd(), process.env), "users", safe, "data", "provider-quota-cache.json");
}

type StoredRow = {
  provider_id: string;
  source_mode: string;
  status: string;
  unit: string;
  total_value: string | number | null;
  used_value: string | number | null;
  remaining_value: string | number | null;
  percent_used: string | number | null;
  reset_at: string | null;
  raw_meta_json: unknown;
  error_message: string | null;
  fetched_at: Date | string;
  expires_at: Date | string;
};

function parseMeta(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      const p = JSON.parse(raw);
      return p && typeof p === "object" ? (p as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}

async function readCachedRow(username: string, providerId: string): Promise<StoredRow | null> {
  const safeUser = String(username || "local").trim().toLowerCase() || "local";
  const safeProvider = String(providerId || "").trim().toLowerCase();
  try {
    if (isMysqlEnabled()) {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      const [rows] = await pool.query(
        "SELECT provider_id, source_mode, status, unit, total_value, used_value, remaining_value, percent_used, reset_at, raw_meta_json, error_message, fetched_at, expires_at FROM co_user_provider_quota_cache WHERE username = ? AND provider_id = ? LIMIT 1",
        [safeUser, safeProvider],
      );
      return Array.isArray(rows) && rows[0] ? (rows[0] as StoredRow) : null;
    }
    const fp = localCacheFile(safeUser);
    if (!fs.existsSync(fp)) return null;
    const all = JSON.parse(fs.readFileSync(fp, "utf8")) as Record<string, StoredRow>;
    return all?.[safeProvider] || null;
  } catch {
    return null;
  }
}

async function writeCachedRow(
  username: string,
  row: {
    providerId: string;
    sourceMode: string;
    status: QuotaCacheStatus;
    unit: ProviderQuotaUnit;
    total: number | null;
    used: number | null;
    remaining: number | null;
    percentUsed: number | null;
    resetAt: string | null;
    rawMeta: Record<string, unknown>;
    errorMessage: string | null;
    ttlSeconds: number;
  },
): Promise<{ fetchedAt: string; expiresAt: string }> {
  const safeUser = String(username || "local").trim().toLowerCase() || "local";
  const safeProvider = String(row.providerId || "").trim().toLowerCase();
  const now = new Date();
  const expires = new Date(now.getTime() + Math.max(10, row.ttlSeconds) * 1000);
  try {
    if (isMysqlEnabled()) {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.query(
        `INSERT INTO co_user_provider_quota_cache
          (username, provider_id, source_mode, status, unit, total_value, used_value, remaining_value, percent_used, reset_at, raw_meta_json, error_message, fetched_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? SECOND))
         ON DUPLICATE KEY UPDATE
          source_mode = VALUES(source_mode),
          status = VALUES(status),
          unit = VALUES(unit),
          total_value = VALUES(total_value),
          used_value = VALUES(used_value),
          remaining_value = VALUES(remaining_value),
          percent_used = VALUES(percent_used),
          reset_at = VALUES(reset_at),
          raw_meta_json = VALUES(raw_meta_json),
          error_message = VALUES(error_message),
          fetched_at = NOW(),
          expires_at = DATE_ADD(NOW(), INTERVAL ? SECOND)`,
        [
          safeUser,
          safeProvider,
          row.sourceMode,
          row.status,
          row.unit,
          row.total,
          row.used,
          row.remaining,
          row.percentUsed,
          row.resetAt ? row.resetAt.slice(0, 64) : null,
          JSON.stringify(row.rawMeta || {}),
          row.errorMessage ? row.errorMessage.slice(0, 255) : null,
          Math.max(10, row.ttlSeconds),
          Math.max(10, row.ttlSeconds),
        ],
      );
      return { fetchedAt: now.toISOString(), expiresAt: expires.toISOString() };
    }
    const fp = localCacheFile(safeUser);
    let all: Record<string, StoredRow> = {};
    if (fs.existsSync(fp)) {
      all = JSON.parse(fs.readFileSync(fp, "utf8")) as Record<string, StoredRow>;
    }
    all[safeProvider] = {
      provider_id: safeProvider,
      source_mode: row.sourceMode,
      status: row.status,
      unit: row.unit,
      total_value: row.total,
      used_value: row.used,
      remaining_value: row.remaining,
      percent_used: row.percentUsed,
      reset_at: row.resetAt,
      raw_meta_json: row.rawMeta,
      error_message: row.errorMessage,
      fetched_at: now.toISOString(),
      expires_at: expires.toISOString(),
    };
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, `${JSON.stringify(all, null, 2)}\n`, "utf8");
  } catch {
    // Cache failure must not break main API response
  }
  return { fetchedAt: now.toISOString(), expiresAt: expires.toISOString() };
}

/**
 * Menyimpan snapshot header rate-limit (OpenAI / Anthropic) atau timestamp 429 (Gemini).
 */
export async function saveProviderRateLimitSnapshot(
  username: string | undefined,
  providerId: string,
  headers: Headers,
  statusCode: number,
  apiKey?: string,
): Promise<void> {
  if (!username) return;
  const pickNum = (...names: string[]): number | null => {
    for (const n of names) {
      const v = headers.get(n);
      if (v !== null && v.trim() !== "") {
        const parsed = Number(v);
        if (Number.isFinite(parsed)) return parsed;
      }
    }
    return null;
  };
  const pickStr = (...names: string[]): string | null => {
    for (const n of names) {
      const v = headers.get(n);
      if (v !== null && v.trim() !== "") return v.trim();
    }
    return null;
  };

  const requestsLimit = pickNum("x-ratelimit-limit-requests", "anthropic-ratelimit-requests-limit");
  const requestsRemaining = pickNum("x-ratelimit-remaining-requests", "anthropic-ratelimit-requests-remaining");
  const requestsReset = pickStr("x-ratelimit-reset-requests", "anthropic-ratelimit-requests-reset");
  const tokensLimit = pickNum("x-ratelimit-limit-tokens", "anthropic-ratelimit-tokens-limit", "anthropic-ratelimit-input-tokens-limit");
  const tokensRemaining = pickNum("x-ratelimit-remaining-tokens", "anthropic-ratelimit-tokens-remaining", "anthropic-ratelimit-input-tokens-remaining");
  const tokensReset = pickStr("x-ratelimit-reset-tokens", "anthropic-ratelimit-tokens-reset", "anthropic-ratelimit-input-tokens-reset");

  const hasAny =
    requestsLimit !== null ||
    requestsRemaining !== null ||
    tokensLimit !== null ||
    tokensRemaining !== null ||
    statusCode === 429;
  if (!hasAny) return;

  const prev = await readCachedRow(username, providerId);
  const prevMeta = parseMeta(prev?.raw_meta_json);
  const prevRl = (prevMeta.rateLimit && typeof prevMeta.rateLimit === "object"
    ? prevMeta.rateLimit
    : {}) as Record<string, unknown>;

  const nextMeta: Record<string, unknown> = {
    ...prevMeta,
    ...(apiKey ? { keyFingerprint: keyFingerprint(apiKey) } : {}),
    rateLimit: {
      requestsLimit: requestsLimit ?? prevRl.requestsLimit ?? null,
      requestsRemaining: requestsRemaining ?? prevRl.requestsRemaining ?? null,
      requestsReset: requestsReset ?? prevRl.requestsReset ?? null,
      tokensLimit: tokensLimit ?? prevRl.tokensLimit ?? null,
      tokensRemaining: tokensRemaining ?? prevRl.tokensRemaining ?? null,
      tokensReset: tokensReset ?? prevRl.tokensReset ?? null,
      last429At: statusCode === 429 ? new Date().toISOString() : prevRl.last429At ?? null,
    },
  };

  const prevMode = prev?.source_mode || "headers_only";
  const computed =
    prevMode === "openrouter_credits" || prevMode === "openrouter_key" || prevMode === "custom_endpoint"
      ? {
          total: toFiniteNumber(prev?.total_value),
          used: toFiniteNumber(prev?.used_value),
          remaining: toFiniteNumber(prev?.remaining_value),
          percentUsed: toFiniteNumber(prev?.percent_used),
        }
      : computeDerived(tokensLimit, null, tokensRemaining);

  await writeCachedRow(username, {
    providerId,
    sourceMode: prevMode === "ledger" ? "headers_only" : prevMode,
    status: (prev?.status as QuotaCacheStatus) || "ok",
    unit: normalizeUnit(prev?.unit || "TOKENS"),
    total: computed.total,
    used: computed.used,
    remaining: computed.remaining,
    percentUsed: computed.percentUsed,
    resetAt: tokensReset || requestsReset || prev?.reset_at || null,
    rawMeta: nextMeta,
    errorMessage: prev?.error_message || null,
    ttlSeconds: DEFAULT_CACHE_TTL_SEC,
  });
}

async function fetchOpenRouterLive(
  apiKey: string,
  preferKeyEndpoint: boolean,
): Promise<{
  sourceMode: string;
  status: QuotaCacheStatus;
  unit: ProviderQuotaUnit;
  total: number | null;
  used: number | null;
  remaining: number | null;
  percentUsed: number | null;
  resetAt: string | null;
  errorMessage: string | null;
}> {
  if (!preferKeyEndpoint) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/credits", {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: { total_credits?: number; total_usage?: number } };
        const total = toFiniteNumber(json?.data?.total_credits);
        const used = toFiniteNumber(json?.data?.total_usage);
        if (total !== null && used !== null) {
          const d = computeDerived(total, used, null);
          return { sourceMode: "openrouter_credits", status: "ok", unit: "USD", ...d, resetAt: null, errorMessage: null };
        }
      }
      if (res.status !== 403 && res.status !== 401) {
        return {
          sourceMode: "openrouter_credits",
          status: "error",
          unit: "USD",
          total: null,
          used: null,
          remaining: null,
          percentUsed: null,
          resetAt: null,
          errorMessage: `OpenRouter /credits HTTP ${res.status}`,
        };
      }
    } catch (err) {
      return {
        sourceMode: "openrouter_credits",
        status: "error",
        unit: "USD",
        total: null,
        used: null,
        remaining: null,
        percentUsed: null,
        resetAt: null,
        errorMessage: err instanceof Error ? err.message : "Gagal memanggil OpenRouter /credits",
      };
    }
  }

  // Fallback otomatis ke /api/v1/key (mendukung API key inference biasa)
  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) {
      return {
        sourceMode: "openrouter_key",
        status: "auth_error",
        unit: "USD",
        total: null,
        used: null,
        remaining: null,
        percentUsed: null,
        resetAt: null,
        errorMessage: `OpenRouter /key HTTP ${res.status}`,
      };
    }
    if (!res.ok) {
      return {
        sourceMode: "openrouter_key",
        status: "error",
        unit: "USD",
        total: null,
        used: null,
        remaining: null,
        percentUsed: null,
        resetAt: null,
        errorMessage: `OpenRouter /key HTTP ${res.status}`,
      };
    }
    const json = (await res.json()) as { data?: Record<string, unknown> };
    const limit = toFiniteNumber(json?.data?.limit);
    const usage = toFiniteNumber(json?.data?.usage);
    const remaining = toFiniteNumber(json?.data?.limit_remaining);
    const resetAt = typeof json?.data?.limit_reset === "string" ? json.data.limit_reset : null;
    const d = computeDerived(limit, usage, remaining);
    return { sourceMode: "openrouter_key", status: "ok", unit: "USD", ...d, resetAt, errorMessage: null };
  } catch (err) {
    return {
      sourceMode: "openrouter_key",
      status: "error",
      unit: "USD",
      total: null,
      used: null,
      remaining: null,
      percentUsed: null,
      resetAt: null,
      errorMessage: err instanceof Error ? err.message : "Gagal memanggil OpenRouter /key",
    };
  }
}

async function fetchCustomQuotaEndpoint(
  cfg: ProviderQuotaConfig,
  apiKey: string,
): Promise<{
  sourceMode: string;
  status: QuotaCacheStatus;
  unit: ProviderQuotaUnit;
  total: number | null;
  used: number | null;
  remaining: number | null;
  percentUsed: number | null;
  resetAt: string | null;
  errorMessage: string | null;
}> {
  const unit = normalizeUnit(cfg.mapping?.unit);
  if (!cfg.url || !isSafeQuotaUrl(cfg.url)) {
    return {
      sourceMode: "custom_endpoint",
      status: "error",
      unit,
      total: null,
      used: null,
      remaining: null,
      percentUsed: null,
      resetAt: null,
      errorMessage: "URL endpoint quota tidak valid atau mengarah ke jaringan lokal/privat.",
    };
  }
  const authHeader = cfg.authHeader?.trim() || "Authorization";
  const authPrefix = cfg.authPrefix ?? "Bearer ";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey) headers[authHeader] = `${authPrefix}${apiKey}`;

  try {
    const res = await fetch(cfg.url, {
      method: cfg.method === "POST" ? "POST" : "GET",
      headers,
      signal: AbortSignal.timeout(Math.min(10_000, Math.max(1000, cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS))),
    });
    if (res.status === 401 || res.status === 403) {
      return {
        sourceMode: "custom_endpoint",
        status: "auth_error",
        unit,
        total: null,
        used: null,
        remaining: null,
        percentUsed: null,
        resetAt: null,
        errorMessage: `Endpoint quota mengembalikan HTTP ${res.status}`,
      };
    }
    if (!res.ok) {
      return {
        sourceMode: "custom_endpoint",
        status: "error",
        unit,
        total: null,
        used: null,
        remaining: null,
        percentUsed: null,
        resetAt: null,
        errorMessage: `Endpoint quota mengembalikan HTTP ${res.status}`,
      };
    }
    const json = await res.json();
    const total = toFiniteNumber(resolveJsonPath(json, cfg.mapping?.totalPath));
    const used = toFiniteNumber(resolveJsonPath(json, cfg.mapping?.usedPath));
    const remaining = toFiniteNumber(resolveJsonPath(json, cfg.mapping?.remainingPath));
    const rawReset = resolveJsonPath(json, cfg.mapping?.resetAtPath);
    const resetAt = rawReset !== undefined && rawReset !== null ? String(rawReset) : null;
    const d = computeDerived(total, used, remaining);
    return {
      sourceMode: "custom_endpoint",
      status: "ok",
      unit,
      ...d,
      resetAt,
      errorMessage: null,
    };
  } catch (err) {
    return {
      sourceMode: "custom_endpoint",
      status: "error",
      unit,
      total: null,
      used: null,
      remaining: null,
      percentUsed: null,
      resetAt: null,
      errorMessage: err instanceof Error ? err.message : "Gagal menghubungi endpoint quota custom.",
    };
  }
}

function summarizeLedgerForProvider(usage: AiUsageSummary, providerId: string): { usedTokens: number; usedUsd: number } {
  const target = providerId.toLowerCase();
  let usedTokens = 0;
  let usedUsd = 0;
  for (const m of usage.byModel || []) {
    if (String(m.provider || "").toLowerCase() === target) {
      usedTokens += Number(m.totalTokens || 0);
      usedUsd += Number(m.totalUsd || 0);
    }
  }
  return { usedTokens, usedUsd };
}

export async function getUserProviderQuotas(params: {
  username?: string;
  providers: AiProviderEntry[];
  env: NodeJS.ProcessEnv;
  usageLedger: AiUsageSummary;
  forceRefresh?: boolean;
}): Promise<NormalizedProviderQuota[]> {
  const username = String(params.username || "local").trim().toLowerCase() || "local";
  const activeProviders = (params.providers || []).filter((p) => p.status === "active");
  const results: NormalizedProviderQuota[] = [];

  for (const provider of activeProviders) {
    const apiKey = String(params.env[provider.envKey] || "").trim();
    const fp = keyFingerprint(apiKey);
    const cfg = provider.quotaConfig;
    const cached = await readCachedRow(username, provider.id);
    const cachedMeta = parseMeta(cached?.raw_meta_json);
    const cachedFp = typeof cachedMeta.keyFingerprint === "string" ? cachedMeta.keyFingerprint : null;
    const cachedRl =
      cachedMeta.rateLimit && typeof cachedMeta.rateLimit === "object"
        ? (cachedMeta.rateLimit as NormalizedProviderQuota["rateLimit"])
        : null;

    const expiresMs = cached?.expires_at ? new Date(cached.expires_at).getTime() : 0;
    const isFresh =
      Boolean(cached) &&
      !params.forceRefresh &&
      Number.isFinite(expiresMs) &&
      Date.now() < expiresMs &&
      cachedFp === fp;

    if (isFresh && cached) {
      results.push({
        providerId: provider.id,
        providerName: provider.name,
        apiFormat: provider.apiFormat,
        sourceMode: cached.source_mode,
        status: (cached.status as QuotaCacheStatus) || "ok",
        unit: normalizeUnit(cached.unit),
        total: toFiniteNumber(cached.total_value),
        used: toFiniteNumber(cached.used_value),
        remaining: toFiniteNumber(cached.remaining_value),
        percentUsed: toFiniteNumber(cached.percent_used),
        resetAt: cached.reset_at || null,
        keyFingerprint: cachedFp,
        fetchedAt: new Date(cached.fetched_at).toISOString(),
        expiresAt: new Date(cached.expires_at).toISOString(),
        cached: true,
        errorMessage: cached.error_message || null,
        rateLimit: cachedRl,
      });
      continue;
    }

    // Tentukan strategi fetch live / fallback
    let fetched: {
      sourceMode: string;
      status: QuotaCacheStatus;
      unit: ProviderQuotaUnit;
      total: number | null;
      used: number | null;
      remaining: number | null;
      percentUsed: number | null;
      resetAt: string | null;
      errorMessage: string | null;
    };

    if (cfg?.enabled && cfg.mode === "custom_endpoint" && apiKey) {
      fetched = await fetchCustomQuotaEndpoint(cfg, apiKey);
    } else if (provider.apiFormat === "openrouter" && apiKey) {
      fetched = await fetchOpenRouterLive(apiKey, cfg?.mode === "openrouter_key");
    } else if (cachedRl && (cachedRl.tokensRemaining !== null || cachedRl.requestsRemaining !== null)) {
      const d = computeDerived(
        toFiniteNumber(cachedRl.tokensLimit),
        null,
        toFiniteNumber(cachedRl.tokensRemaining),
      );
      fetched = {
        sourceMode: "headers_only",
        status: "ok",
        unit: "TOKENS",
        ...d,
        resetAt: cachedRl.tokensReset || cachedRl.requestsReset || null,
        errorMessage: null,
      };
    } else {
      const ledger = summarizeLedgerForProvider(params.usageLedger, provider.id);
      fetched = {
        sourceMode: "ledger",
        status: apiKey ? "unsupported" : "ok",
        unit: "TOKENS",
        total: null,
        used: ledger.usedTokens,
        remaining: null,
        percentUsed: null,
        resetAt: null,
        errorMessage: null,
      };
    }

    const ttlSeconds = fetched.status === "error" || fetched.status === "auth_error" ? ERROR_CACHE_TTL_SEC : DEFAULT_CACHE_TTL_SEC;
    const rawMeta: Record<string, unknown> = {
      ...(fp ? { keyFingerprint: fp } : {}),
      ...(cachedRl ? { rateLimit: cachedRl } : {}),
    };
    const { fetchedAt, expiresAt } = await writeCachedRow(username, {
      providerId: provider.id,
      ...fetched,
      rawMeta,
      ttlSeconds,
    });

    results.push({
      providerId: provider.id,
      providerName: provider.name,
      apiFormat: provider.apiFormat,
      sourceMode: fetched.sourceMode,
      status: fetched.status,
      unit: fetched.unit,
      total: fetched.total,
      used: fetched.used,
      remaining: fetched.remaining,
      percentUsed: fetched.percentUsed,
      resetAt: fetched.resetAt,
      keyFingerprint: fp,
      fetchedAt,
      expiresAt,
      cached: false,
      errorMessage: fetched.errorMessage,
      rateLimit: cachedRl,
    });
  }

  return results;
}

export interface FlattenedJsonField {
  path: string;
  value: string;
  type: "number" | "string" | "boolean";
}

export function flattenJsonFields(
  obj: unknown,
  prefix = "",
  maxDepth = 4,
  maxFields = 100,
  out: FlattenedJsonField[] = [],
  depth = 0,
): FlattenedJsonField[] {
  if (out.length >= maxFields || depth > maxDepth || obj === null || obj === undefined) return out;
  if (typeof obj === "number" || typeof obj === "string" || typeof obj === "boolean") {
    if (prefix) {
      out.push({
        path: prefix,
        value: typeof obj === "string" ? obj.slice(0, 80) : String(obj),
        type: typeof obj === "number" ? "number" : typeof obj === "boolean" ? "boolean" : "string",
      });
    }
    return out;
  }
  if (Array.isArray(obj)) {
    const limit = Math.min(obj.length, 5);
    for (let i = 0; i < limit; i++) {
      if (out.length >= maxFields) break;
      const nextPrefix = prefix ? `${prefix}.${i}` : String(i);
      flattenJsonFields(obj[i], nextPrefix, maxDepth, maxFields, out, depth + 1);
    }
    return out;
  }
  if (typeof obj === "object") {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (out.length >= maxFields) break;
      const nextPrefix = prefix ? `${prefix}.${k}` : k;
      flattenJsonFields(v, nextPrefix, maxDepth, maxFields, out, depth + 1);
    }
  }
  return out;
}

export async function testQuotaEndpoint(params: {
  url: string;
  method?: "GET" | "POST";
  authHeader?: string;
  authPrefix?: string;
  timeoutMs?: number;
  apiKey?: string;
}): Promise<{
  ok: boolean;
  status: number;
  fields: FlattenedJsonField[];
  sampleJson: unknown;
  error?: string;
}> {
  const url = String(params.url || "").trim();
  if (!url || !isSafeQuotaUrl(url)) {
    return {
      ok: false,
      status: 400,
      fields: [],
      sampleJson: null,
      error: "URL endpoint quota tidak valid atau mengarah ke jaringan lokal/privat.",
    };
  }
  const authHeader = params.authHeader?.trim() || "Authorization";
  const authPrefix = params.authPrefix ?? "Bearer ";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (params.apiKey?.trim()) {
    headers[authHeader] = `${authPrefix}${params.apiKey.trim()}`;
  }
  try {
    const res = await fetch(url, {
      method: params.method === "POST" ? "POST" : "GET",
      headers,
      signal: AbortSignal.timeout(Math.min(10_000, Math.max(1000, params.timeoutMs ?? 4000))),
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      return {
        ok: false,
        status: res.status,
        fields: [],
        sampleJson: text.slice(0, 500),
        error: `Response bukan JSON valid (HTTP ${res.status}).`,
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        fields: flattenJsonFields(json),
        sampleJson: json,
        error: `Endpoint mengembalikan HTTP ${res.status}.`,
      };
    }
    return {
      ok: true,
      status: res.status,
      fields: flattenJsonFields(json),
      sampleJson: json,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      fields: [],
      sampleJson: null,
      error: err instanceof Error ? err.message : "Gagal menghubungi endpoint quota.",
    };
  }
}
