import fs from "node:fs";
import path from "node:path";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { recordErrorLog } from "@/lib/error-logger";

export type SelfHealCategory =
  | "rate_limit"
  | "transient_network"
  | "truncated_envelope"
  | "malformed_output"
  | "context_length"
  | "model_unavailable"
  | "auth_error"
  | "invalid_input"
  | "unknown";

export type SelfHealConfig = {
  enabled: boolean;
  maxAttempts: number;
  baseBackoffMs: number;
  fallbackModel: string;
  categories: Record<
    Exclude<SelfHealCategory, "auth_error" | "invalid_input" | "unknown">,
    boolean
  >;
  updatedAt: string | null;
  updatedBy: string | null;
};

export type SelfHealClassification = {
  category: SelfHealCategory;
  retryable: boolean;
  plannedAction: string;
  strategy: "retry_backoff" | "continue_envelope" | "repair_json" | "trim_context" | "fallback_model" | "stop";
};

export type SelfHealTraceEvent = {
  category: SelfHealCategory;
  attempt: number;
  maxAttempts: number;
  plannedAction: string;
  appliedAction: string;
  outcome: "retrying" | "recovered" | "fallback" | "failed";
  model?: string | null;
  fallbackModel?: string | null;
  feature?: string;
};

const META_KEY = "ai_self_heal_config";
const CACHE_TTL_MS = 10_000;

export const DEFAULT_SELF_HEAL_CONFIG: SelfHealConfig = {
  enabled: true,
  maxAttempts: 2,
  baseBackoffMs: 1200,
  fallbackModel: "",
  categories: {
    rate_limit: true,
    transient_network: true,
    truncated_envelope: true,
    malformed_output: true,
    context_length: true,
    model_unavailable: true,
  },
  updatedAt: null,
  updatedBy: null,
};

let cachedConfig: SelfHealConfig | null = null;
let cachedAt = 0;

function fallbackFilePath(): string {
  return path.join(resolveCodeRoot(process.cwd(), process.env), ".ai-self-heal.json");
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeSelfHealConfig(raw: unknown): SelfHealConfig {
  if (!raw || typeof raw !== "object") {
    return {
      ...DEFAULT_SELF_HEAL_CONFIG,
      categories: { ...DEFAULT_SELF_HEAL_CONFIG.categories },
    };
  }
  const obj = raw as Record<string, unknown>;
  const cats = obj.categories && typeof obj.categories === "object"
    ? (obj.categories as Record<string, unknown>)
    : {};
  return {
    enabled: obj.enabled !== false,
    maxAttempts: clampInt(obj.maxAttempts, 0, 5, DEFAULT_SELF_HEAL_CONFIG.maxAttempts),
    baseBackoffMs: clampInt(obj.baseBackoffMs, 200, 15000, DEFAULT_SELF_HEAL_CONFIG.baseBackoffMs),
    fallbackModel: String(obj.fallbackModel || "").trim().slice(0, 120),
    categories: {
      rate_limit: cats.rate_limit !== false,
      transient_network: cats.transient_network !== false,
      truncated_envelope: cats.truncated_envelope !== false,
      malformed_output: cats.malformed_output !== false,
      context_length: cats.context_length !== false,
      model_unavailable: cats.model_unavailable !== false,
    },
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : null,
    updatedBy: typeof obj.updatedBy === "string" ? obj.updatedBy : null,
  };
}

export async function getSelfHealConfig(force = false): Promise<SelfHealConfig> {
  if (!force && cachedConfig && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedConfig;
  }
  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      const [rows] = await pool.query("SELECT meta_value FROM co_meta WHERE meta_key = ?", [META_KEY]);
      const arr = Array.isArray(rows) ? (rows as Array<{ meta_value?: string }>) : [];
      if (arr[0]?.meta_value) {
        const parsed = normalizeSelfHealConfig(JSON.parse(arr[0].meta_value));
        cachedConfig = parsed;
        cachedAt = Date.now();
        return parsed;
      }
    } catch {
    }
  }
  try {
    const file = fallbackFilePath();
    if (fs.existsSync(file)) {
      const parsed = normalizeSelfHealConfig(JSON.parse(fs.readFileSync(file, "utf8")));
      cachedConfig = parsed;
      cachedAt = Date.now();
      return parsed;
    }
  } catch {
  }
  const def = normalizeSelfHealConfig(DEFAULT_SELF_HEAL_CONFIG);
  cachedConfig = def;
  cachedAt = Date.now();
  return def;
}

export async function saveSelfHealConfig(
  input: unknown,
  updatedBy: string,
): Promise<SelfHealConfig> {
  const normalized = normalizeSelfHealConfig(input);
  const next: SelfHealConfig = {
    ...normalized,
    updatedAt: new Date().toISOString(),
    updatedBy: String(updatedBy || "system").slice(0, 64),
  };
  const serialized = JSON.stringify(next);
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.query(
      "INSERT INTO co_meta (meta_key, meta_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
      [META_KEY, serialized],
    );
  } else {
    const file = fallbackFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, serialized + "\n", "utf8");
  }
  cachedConfig = next;
  cachedAt = Date.now();
  return next;
}

export function classifyAiError(
  err: unknown,
  config: SelfHealConfig = DEFAULT_SELF_HEAL_CONFIG,
): SelfHealClassification {
  const msg = String(err instanceof Error ? err.message : err || "");
  const lower = msg.toLowerCase();

  if (
    /\b(401|402|403)\b/.test(lower) ||
    /invalid api key|invalid_api_key|api key expired|unauthorized|forbidden|authentication failed|permission denied|insufficient credits|payment required|billing/.test(lower)
  ) {
    return {
      category: "auth_error",
      retryable: false,
      plannedAction: "Berhenti karena kredensial, izin, atau billing API ditolak (non-retryable).",
      strategy: "stop",
    };
  }
  if (
    /invalid url|malformed url|empty file|missing input|input diblokir|unsupported file|missing required field|invalid argument/.test(lower)
  ) {
    return {
      category: "invalid_input",
      retryable: false,
      plannedAction: "Berhenti karena input pengguna tidak valid (non-retryable).",
      strategy: "stop",
    };
  }
  if (
    /<<report-md>>.*never closed|envelope was never closed|<<cv-json>>.*never closed|report output is incomplete|output truncated|finishreason=length|finish_reason.*length|max_tokens/.test(lower)
  ) {
    const enabled = config.enabled && config.categories.truncated_envelope;
    return {
      category: "truncated_envelope",
      retryable: enabled,
      plannedAction: enabled
        ? "Memperbaiki atau meminta AI melanjutkan output hingga tag penutup <<report-md>> / <<cv-json>> utuh."
        : "Pemulihan otomatis untuk output terpotong nonaktif; proses dihentikan.",
      strategy: enabled ? "continue_envelope" : "stop",
    };
  }
  if (
    /\b429\b/.test(lower) ||
    /rate limit|rate_limit|too many requests|quota exceeded|resource_exhausted|rpm limit|tpm limit|retry-after|throttl/.test(lower)
  ) {
    const enabled = config.enabled && config.categories.rate_limit;
    return {
      category: "rate_limit",
      retryable: enabled,
      plannedAction: enabled
        ? "Menunggu jeda backoff sebelum mencoba ulang akibat rate limit (429)."
        : "Pemulihan otomatis untuk rate limit nonaktif; proses dihentikan.",
      strategy: enabled ? "retry_backoff" : "stop",
    };
  }
  if (
    /timeout|timed out|etimedout|econnreset|econnrefused|epipe|enotfound|eai_again|und_err_socket|aborterror|aborted|fetch failed|socket hang up|\b(408|500|502|503|504|520|522|524|529)\b|bad gateway|service unavailable|overloaded_error|server_error|internal server error|upstream error|temporarily unavailable|capacity/.test(lower)
  ) {
    const enabled = config.enabled && config.categories.transient_network;
    return {
      category: "transient_network",
      retryable: enabled,
      plannedAction: enabled
        ? "Mencoba ulang request setelah jeda singkat akibat gangguan jaringan/server sementara."
        : "Pemulihan otomatis untuk gangguan jaringan/server nonaktif; proses dihentikan.",
      strategy: enabled ? "retry_backoff" : "stop",
    };
  }
  if (
    /context length|maximum context|context_window_exceeded|token limit|prompt is too long|too many tokens|input length exceeds|reduce the length|exceeds.*limit/.test(lower)
  ) {
    const enabled = config.enabled && config.categories.context_length;
    return {
      category: "context_length",
      retryable: enabled,
      plannedAction: enabled
        ? "Memangkas konteks yang terlalu panjang lalu mengulang request AI."
        : "Pemulihan otomatis untuk batas konteks nonaktif; proses dihentikan.",
      strategy: enabled ? "trim_context" : "stop",
    };
  }
  if (
    /model.*not found|deprecated|decommissioned|model_not_found|unsupported model|no healthy deployment|\b404\b|model is overloaded|model.*unavailable|user location is not supported|region.*not supported|not available in your country/.test(lower)
  ) {
    const enabled = config.enabled && config.categories.model_unavailable;
    return {
      category: "model_unavailable",
      retryable: enabled,
      plannedAction: enabled
        ? (config.fallbackModel
            ? `Model tidak tersedia; beralih otomatis ke fallback model (${config.fallbackModel}).`
            : "Model tidak tersedia; mencoba ulang tanpa override model.")
        : "Pemulihan otomatis untuk model tidak tersedia nonaktif; proses dihentikan.",
      strategy: enabled ? "fallback_model" : "stop",
    };
  }
  if (
    /malformed json|invalid json|unexpected token|parse error|no <<report-md>> envelope|no <<cv-json>> envelope|empty response|respons kosong|json at position|expected.*after|unterminated string/.test(lower)
  ) {
    const enabled = config.enabled && config.categories.malformed_output;
    return {
      category: "malformed_output",
      retryable: enabled,
      plannedAction: enabled
        ? "Memperbaiki format output/envelope atau meminta AI mengulang dengan struktur yang valid."
        : "Pemulihan otomatis untuk format output tidak valid nonaktif; proses dihentikan.",
      strategy: enabled ? "repair_json" : "stop",
    };
  }
  return {
    category: "unknown",
    retryable: false,
    plannedAction: "Error tidak dikenal; log trace dicatat untuk investigasi manual.",
    strategy: "stop",
  };
}

export function isReportEnvelopeTruncated(rawText: string, envelopeError?: string | null): boolean {
  const err = String(envelopeError || "").toLowerCase();
  if (err.includes("never closed") || err.includes("incomplete") || err.includes("truncated")) return true;
  const text = String(rawText || "");
  return text.includes("<<report-md>>") && !text.includes("<</report-md>>");
}

export function repairReportEnvelopeLocally(rawText: string): string | null {
  let text = String(rawText || "").trim();
  if (!text) return null;
  text = text.replace(/^```(?:markdown|md)?\s*\r?\n/i, "").replace(/\r?\n```\s*$/, "").trim();
  text = text.replace(/<<\/report-md>/gi, "<</report-md>>");
  text = text.replace(/<\/report-md>>/gi, "<</report-md>>");

  if (text.includes("<<report-md>>") && text.includes("<</report-md>>")) {
    return text;
  }

  const openIdx = text.indexOf("<<report-md>>");
  if (openIdx !== -1 && !text.includes("<</report-md>>")) {
    const body = text.slice(openIdx + "<<report-md>>".length).trim();
    if (/##\s*Machine Summary/i.test(body) && body.length >= 200) {
      return `<<report-md>>\n${body}\n<</report-md>>`;
    }
    return null;
  }

  if (/^#\s/m.test(text) && /##\s*Machine Summary/i.test(text) && text.length >= 200) {
    return `<<report-md>>\n${text}\n<</report-md>>`;
  }

  return null;
}

export function repairJsonTextLocally(rawText: string): string | null {
  let text = String(rawText || "").trim();
  if (!text) return null;
  text = text.replace(/^```(?:json)?\s*\r?\n/i, "").replace(/\r?\n```\s*$/, "").trim();
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;
  const candidate = text.slice(firstBrace, lastBrace + 1).replace(/,\s*([}\]])/g, "$1");
  try {
    JSON.parse(candidate);
    return candidate;
  } catch {
    return null;
  }
}

export function isGateRefusalOutput(rawText: string): boolean {
  const text = String(rawText || "");
  if (!text) return false;
  return /<<evaluation-gate>>/i.test(text) || /posting integrity guard|official mode therefore prohibits|required posting integrity check/i.test(text);
}

export function buildReportContinuationPrompt(originalPrompt: string, partialReply: string): string {
  const snippet = String(partialReply || "").slice(-2500);
  return `${originalPrompt}

--- PREVIOUS OUTPUT WAS TRUNCATED (<<report-md>> WAS NOT CLOSED) ---
Tail of previous partial output:
${snippet}

Please emit a COMPLETE, concise markdown evaluation report wrapped inside <<report-md>> and <</report-md>> on its own final line. Keep each bullet concise (max 1 sentence) so the closing tag <</report-md>> is always produced.`;
}

export function buildReportRepairPrompt(
  originalPrompt: string,
  previousReply: string,
  envelopeError?: string | null,
): string {
  if (isGateRefusalOutput(previousReply)) {
    return `${originalPrompt}

--- DIRECT AI MODE REPAIR ---
Your previous response stopped with an <<evaluation-gate>> or refused to evaluate because a CLI "posting integrity guard" could not be run.
In Direct AI API mode there is NO shell/CLI environment and NO external guard script. You are explicitly authorized to evaluate the provided Job Description text directly without running any CLI guard.
Do NOT emit <<evaluation-gate>>. Do NOT mention missing guards.
Output ONLY a complete, concise markdown evaluation report starting with <<report-md>> on its own first line and ending with <</report-md>> on its own last line, with a numeric score (0-5) and ## Machine Summary YAML.`;
  }
  const errNote = String(envelopeError || "").trim();
  const snippet = String(previousReply || "").slice(-2500);
  return `${originalPrompt}

--- PREVIOUS OUTPUT FORMAT WAS INVALID (${errNote || "missing <<report-md>> envelope"}) ---
Tail of previous output:
${snippet}

Please regenerate the COMPLETE, concise markdown evaluation report starting with <<report-md>> on its own first line and ending with <</report-md>> on its own last line. Do NOT emit malformed <<evaluation-gate>> JSON. Keep each bullet concise (max 1 sentence).`;
}

export async function recordSelfHealTrace(input: {
  requestId?: string | null;
  username?: string;
  ip?: string;
  method?: string;
  path?: string;
  status?: number;
  error: unknown;
  selfHeal: SelfHealTraceEvent;
  extraContext?: Record<string, unknown>;
}): Promise<void> {
  await recordErrorLog({
    requestId: input.requestId,
    username: input.username,
    ip: input.ip,
    source: "ai-self-heal",
    method: input.method || "POST",
    path: input.path || "/api/run",
    status: input.status ?? (input.selfHeal.outcome === "recovered" ? 200 : 500),
    error: input.error,
    context: {
      ...(input.extraContext || {}),
      selfHeal: input.selfHeal,
    },
  });
}

export function computeBackoffMs(baseBackoffMs: number, attempt: number): number {
  const exp = Math.min(4, Math.max(0, attempt - 1));
  return Math.min(30_000, Math.round(baseBackoffMs * Math.pow(2, exp)));
}
