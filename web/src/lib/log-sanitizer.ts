import fs from "node:fs";
import path from "node:path";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";

export type LogSanitizerRule = {
  id: string;
  label: string;
  pattern: string;
  flags: string;
  replacement: string;
  isRegex: boolean;
  enabled: boolean;
};

export type LogSanitizerConfig = {
  enabled: boolean;
  rules: LogSanitizerRule[];
  updatedAt: string | null;
  updatedBy: string | null;
};

const META_KEY = "log_sanitizer_config";
const CACHE_TTL_MS = 10_000;

export const DEFAULT_SANITIZER_RULES: LogSanitizerRule[] = [
  {
    id: "bearer-header",
    label: "Bearer Authorization Header",
    pattern: "(Bearer\\s+)[A-Za-z0-9._-]+",
    flags: "gi",
    replacement: "$1[REDACTED]",
    isRegex: true,
    enabled: true,
  },
  {
    id: "cops-token",
    label: "Career-Ops Token & Session",
    pattern: "(cops_(?:tok|sid)_[A-Za-z0-9_-]+)",
    flags: "gi",
    replacement: "[REDACTED_TOKEN]",
    isRegex: true,
    enabled: true,
  },
  {
    id: "api-keys-sk-aiza",
    label: "API Keys (sk- / AIza)",
    pattern: "(sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{12,})",
    flags: "g",
    replacement: "[REDACTED_KEY]",
    isRegex: true,
    enabled: true,
  },
  {
    id: "cf-tunnel-token",
    label: "Cloudflare Tunnel & User Token",
    pattern: "(cfut_[A-Za-z0-9_-]{10,}|eyJh[A-Za-z0-9._-]{20,})",
    flags: "g",
    replacement: "[REDACTED_TOKEN]",
    isRegex: true,
    enabled: true,
  },
  {
    id: "query-secret-params",
    label: "Query Params (token/apiKey/password)",
    pattern: "([?&](?:token|api_token|apiKey|callbackToken|password|secret)=)[^&\\s]+",
    flags: "gi",
    replacement: "$1[REDACTED]",
    isRegex: true,
    enabled: true,
  },
  {
    id: "json-secret-fields",
    label: "JSON Secret Fields (password/cookie/apiKey)",
    pattern: "(\"(?:password|apiKey|api_key|secret|authorization|cookie|set-cookie|token)\"\\s*:\\s*\")[^\"]+(\")",
    flags: "gi",
    replacement: "$1[REDACTED]$2",
    isRegex: true,
    enabled: true,
  },
];

let cachedConfig: LogSanitizerConfig | null = null;
let cachedAt = 0;

function fallbackFilePath(): string {
  return path.join(resolveCodeRoot(process.cwd(), process.env), ".log-sanitizer.json");
}

function defaultConfig(): LogSanitizerConfig {
  return {
    enabled: true,
    rules: DEFAULT_SANITIZER_RULES.map((r) => ({ ...r })),
    updatedAt: null,
    updatedBy: null,
  };
}

function safeFlags(flags: string): string {
  const allowed = new Set(["g", "i", "m", "s"]);
  const out: string[] = [];
  for (const ch of String(flags || "g")) {
    if (allowed.has(ch) && !out.includes(ch)) out.push(ch);
  }
  if (!out.includes("g")) out.push("g");
  return out.join("");
}

export function normalizeLogSanitizerConfig(raw: unknown): LogSanitizerConfig {
  if (!raw || typeof raw !== "object") return defaultConfig();
  const obj = raw as Record<string, unknown>;
  const enabled = obj.enabled !== false;
  const rawRules = Array.isArray(obj.rules) ? obj.rules : DEFAULT_SANITIZER_RULES;
  const rules: LogSanitizerRule[] = [];
  const seen = new Set<string>();
  for (const item of rawRules) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const pattern = String(r.pattern ?? "").trim();
    if (!pattern) continue;
    const idRaw = String(r.id || `rule-${rules.length + 1}`).trim().slice(0, 64);
    const id = seen.has(idRaw) ? `${idRaw}-${rules.length + 1}` : idRaw;
    seen.add(id);
    const isRegex = r.isRegex !== false;
    const flags = safeFlags(String(r.flags || "g"));
    if (isRegex) {
      try {
        new RegExp(pattern, flags);
      } catch {
        continue;
      }
    }
    rules.push({
      id,
      label: String(r.label || id).trim().slice(0, 120),
      pattern: pattern.slice(0, 500),
      flags,
      replacement: String(r.replacement ?? "[REDACTED]").slice(0, 120),
      isRegex,
      enabled: r.enabled !== false,
    });
    if (rules.length >= 100) break;
  }
  return {
    enabled,
    rules: rules.length > 0 ? rules : DEFAULT_SANITIZER_RULES.map((r) => ({ ...r })),
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : null,
    updatedBy: typeof obj.updatedBy === "string" ? obj.updatedBy : null,
  };
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function applySanitizerRules(input: string, config: LogSanitizerConfig): string {
  let out = String(input || "");
  if (!config.enabled || !out) return out;
  for (const rule of config.rules) {
    if (!rule.enabled || !rule.pattern) continue;
    try {
      const source = rule.isRegex ? rule.pattern : escapeRegExp(rule.pattern);
      const regex = new RegExp(source, safeFlags(rule.flags));
      out = out.replace(regex, rule.replacement);
    } catch {
      continue;
    }
  }
  return out;
}

export function getCachedLogSanitizerConfig(): LogSanitizerConfig {
  return cachedConfig || defaultConfig();
}

export function setCachedLogSanitizerConfig(config: LogSanitizerConfig): void {
  cachedConfig = config;
  cachedAt = Date.now();
}

export async function getLogSanitizerConfig(force = false): Promise<LogSanitizerConfig> {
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
        const parsed = normalizeLogSanitizerConfig(JSON.parse(arr[0].meta_value));
        setCachedLogSanitizerConfig(parsed);
        return parsed;
      }
    } catch {
    }
  }
  try {
    const file = fallbackFilePath();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, "utf8");
      const parsed = normalizeLogSanitizerConfig(JSON.parse(raw));
      setCachedLogSanitizerConfig(parsed);
      return parsed;
    }
  } catch {
  }
  const def = defaultConfig();
  setCachedLogSanitizerConfig(def);
  return def;
}

export async function saveLogSanitizerConfig(
  input: unknown,
  updatedBy: string,
): Promise<LogSanitizerConfig> {
  const normalized = normalizeLogSanitizerConfig(input);
  const next: LogSanitizerConfig = {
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
  setCachedLogSanitizerConfig(next);
  return next;
}

export function previewSanitizer(sample: string, config: LogSanitizerConfig): {
  sanitized: string;
  matchedRules: string[];
} {
  let sanitized = String(sample || "");
  const matchedRules: string[] = [];
  if (!config.enabled) return { sanitized, matchedRules };
  for (const rule of config.rules) {
    if (!rule.enabled || !rule.pattern) continue;
    try {
      const source = rule.isRegex ? rule.pattern : escapeRegExp(rule.pattern);
      const regex = new RegExp(source, safeFlags(rule.flags));
      const next = sanitized.replace(regex, rule.replacement);
      if (next !== sanitized) {
        matchedRules.push(rule.label || rule.id);
        sanitized = next;
      }
    } catch {
      continue;
    }
  }
  return { sanitized, matchedRules };
}
