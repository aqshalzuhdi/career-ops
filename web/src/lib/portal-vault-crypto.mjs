import crypto from "node:crypto";

const CIPHER_PREFIX = "enc:v1:";
const KEY_BYTES = 32;
const IV_BYTES = 12;

export function resolveVaultKey(env = process.env) {
  const raw = String(env.CAREER_OPS_VAULT_KEY || "").trim();
  if (!raw) {
    throw new Error("CAREER_OPS_VAULT_KEY is required and cannot be empty");
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  const b64 = Buffer.from(raw, "base64");
  if (b64.length === KEY_BYTES && raw.length >= 43) {
    return b64;
  }
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export function encryptVaultSecret(plaintext, env = process.env) {
  const value = String(plaintext ?? "");
  if (!value) return "";
  const key = resolveVaultKey(env);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${CIPHER_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptVaultSecret(payload, env = process.env) {
  const raw = String(payload ?? "").trim();
  if (!raw) return "";
  if (!raw.startsWith(CIPHER_PREFIX)) {
    throw new Error("Invalid encrypted vault secret format");
  }
  const body = raw.slice(CIPHER_PREFIX.length);
  const parts = body.split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted vault secret payload");
  }
  const key = resolveVaultKey(env);
  const iv = Buffer.from(parts[0], "base64");
  const tag = Buffer.from(parts[1], "base64");
  const ciphertext = Buffer.from(parts[2], "base64");
  if (iv.length !== IV_BYTES || tag.length !== 16) {
    throw new Error("Invalid encrypted vault secret parameters");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

function isPrivateOrBlockedHost(hostname) {
  const host = String(hostname || "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "metadata.google.internal" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (host === "::1" || host === "0:0:0:0:0:0:0:1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((n) => Number(n));
    if (octets.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export function validateSafeExternalUrl(rawUrl, options = {}) {
  const { allowHttp = false, allowPrivate = false } = options;
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return { ok: false, error: "URL is required" };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid URL format" };
  }
  const allowedProtocols = allowHttp ? ["https:", "http:"] : ["https:"];
  if (!allowedProtocols.includes(parsed.protocol)) {
    return { ok: false, error: allowHttp ? "Only http/https URLs are allowed" : "Only https URLs are allowed" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Embedded URL credentials are not allowed" };
  }
  if (!allowPrivate && isPrivateOrBlockedHost(parsed.hostname)) {
    return { ok: false, error: "Private, loopback, or metadata hosts are blocked" };
  }
  return { ok: true, url: parsed.toString() };
}

export function normalizeApplyUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    const trackingParams = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "ref", "fbclid", "gclid", "source"];
    for (const key of trackingParams) {
      parsed.searchParams.delete(key);
    }
    parsed.hash = "";
    const out = parsed.toString();
    return out.endsWith("/") && parsed.pathname !== "/" ? out.slice(0, -1) : out;
  } catch {
    return trimmed.toLowerCase();
  }
}

export function computeJobHash({ applyUrl = "", company = "", title = "" }) {
  const normUrl = normalizeApplyUrl(applyUrl).toLowerCase();
  const normCompany = String(company || "").trim().toLowerCase().replace(/\s+/g, " ");
  const normTitle = String(title || "").trim().toLowerCase().replace(/\s+/g, " ");
  const seed = normUrl ? `url:${normUrl}` : `meta:${normCompany}|${normTitle}`;
  return crypto.createHash("sha256").update(seed, "utf8").digest("hex");
}

export function classifyPortalError({ status = 0, url = "", loginUrl = "", bodyText = "", errorMessage = "" }) {
  const code = Number(status || 0);
  const text = `${bodyText || ""} ${errorMessage || ""}`.toLowerCase();
  const curUrl = String(url || "").toLowerCase();
  const targetLogin = String(loginUrl || "").toLowerCase();

  if (
    text.includes("captcha") ||
    text.includes("recaptcha") ||
    text.includes("turnstile") ||
    text.includes("one-time password") ||
    text.includes("otp") ||
    text.includes("two-factor") ||
    text.includes("2fa") ||
    text.includes("verify you are human")
  ) {
    return {
      type: "NEEDS_MANUAL_AUTH",
      shouldRelogin: false,
      cooldownMs: 12 * 60 * 60 * 1000,
      nextHealthStatus: "NEEDS_MANUAL_AUTH",
    };
  }

  if (
    code === 429 ||
    code === 403 ||
    text.includes("cloudflare") ||
    text.includes("access denied") ||
    text.includes("rate limit") ||
    text.includes("too many requests") ||
    text.includes("blocked")
  ) {
    return {
      type: "BLOCKED",
      shouldRelogin: false,
      cooldownMs: 6 * 60 * 60 * 1000,
      nextHealthStatus: "STALE",
    };
  }

  if (
    code === 401 ||
    (targetLogin && curUrl && curUrl.includes(targetLogin.split("?")[0])) ||
    text.includes("session expired") ||
    text.includes("unauthorized") ||
    text.includes("please log in") ||
    text.includes("sign in to continue")
  ) {
    return {
      type: "SESSION_EXPIRED",
      shouldRelogin: true,
      cooldownMs: 15 * 60 * 1000,
      nextHealthStatus: "STALE",
    };
  }

  if (
    text.includes("selector") ||
    text.includes("schema") ||
    text.includes("unexpected token") ||
    text.includes("no valid jobs") ||
    text.includes("field_mapping")
  ) {
    return {
      type: "SCHEMA_CHANGED",
      shouldRelogin: false,
      cooldownMs: 60 * 60 * 1000,
      nextHealthStatus: "NEEDS_REANALYZE",
    };
  }

  if (
    text.includes("timeout") ||
    text.includes("econnreset") ||
    text.includes("enotfound") ||
    text.includes("fetch failed") ||
    code >= 500
  ) {
    return {
      type: "NETWORK_ERROR",
      shouldRelogin: false,
      cooldownMs: 30 * 60 * 1000,
      nextHealthStatus: "STALE",
    };
  }

  return {
    type: "UNKNOWN",
    shouldRelogin: false,
    cooldownMs: 60 * 60 * 1000,
    nextHealthStatus: "STALE",
  };
}

export function sanitizeMockFixture(input) {
  const sensitiveKeys = /password|secret|token|cookie|authorization|auth|set-cookie|email|phone|ssn|api[-_]?key/i;
  const walk = (val, depth = 0) => {
    if (depth > 6) return "[TRUNCATED]";
    if (val === null || val === undefined) return val;
    if (typeof val === "string") {
      if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(val)) {
        return "[REDACTED_EMAIL]";
      }
      if (/^Bearer\s+/i.test(val)) {
        return "Bearer [REDACTED]";
      }
      return val.slice(0, 400);
    }
    if (typeof val !== "object") return val;
    if (Array.isArray(val)) return val.slice(0, 10).map((item) => walk(item, depth + 1));
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (sensitiveKeys.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = walk(v, depth + 1);
      }
    }
    return out;
  };
  return walk(input);
}

export function validateExtractedJobs(jobs) {
  if (!Array.isArray(jobs) || jobs.length === 0) {
    return { valid: false, jobs: [], reason: "no valid jobs extracted" };
  }
  const clean = [];
  for (const raw of jobs) {
    if (!raw || typeof raw !== "object") continue;
    const title = String(raw.title || "").trim();
    const applyUrl = String(raw.applyUrl || raw.url || "").trim();
    const company = String(raw.company || "").trim();
    const location = String(raw.location || "").trim();
    const description = String(raw.description || raw.jd || "").trim();
    if (!title || !applyUrl) continue;
    const urlCheck = validateSafeExternalUrl(applyUrl, { allowHttp: false });
    if (!urlCheck.ok) continue;
    clean.push({
      title: title.slice(0, 240),
      company: company.slice(0, 180),
      location: location.slice(0, 180),
      applyUrl: urlCheck.url,
      description: description.slice(0, 12000),
      postedAt: raw.postedAt ? String(raw.postedAt).slice(0, 64) : null,
      externalId: raw.externalId ? String(raw.externalId).slice(0, 128) : null,
    });
  }
  if (clean.length === 0) {
    return { valid: false, jobs: [], reason: "no valid jobs matched required schema (title + https applyUrl)" };
  }
  return { valid: true, jobs: clean, reason: null };
}

export function maskSecretValue(value) {
  const s = String(value || "").trim();
  if (!s) return "";
  if (s.length <= 6) return "••••••";
  return `${s.slice(0, 3)}••••${s.slice(-3)}`;
}
