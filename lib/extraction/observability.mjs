import crypto from "node:crypto";

/**
 * Stable structured error codes per TDD-ADDENDUM-CAREER-OPS.md Section 6.
 */
export const ERROR_CODES = Object.freeze({
  // Extraction errors
  EXTRACTION_SCHEMA_INVALID: "EXTRACTION_SCHEMA_INVALID",
  EXTRACTION_SELECTOR_INVALID: "EXTRACTION_SELECTOR_INVALID",
  EXTRACTION_SELECTOR_NOT_FOUND: "EXTRACTION_SELECTOR_NOT_FOUND",
  EXTRACTION_TIMEOUT: "EXTRACTION_TIMEOUT",
  EXTRACTION_ENGINE_FAILURE: "EXTRACTION_ENGINE_FAILURE",
  EXTRACTION_TRANSFORM_FAILED: "EXTRACTION_TRANSFORM_FAILED",
  EXTRACTION_EMPTY_RESULT: "EXTRACTION_EMPTY_RESULT",
  // Website access errors
  SOURCE_URL_INVALID: "SOURCE_URL_INVALID",
  SOURCE_ACCESS_DENIED: "SOURCE_ACCESS_DENIED",
  BOT_CHALLENGE_DETECTED: "BOT_CHALLENGE_DETECTED",
  CAPTCHA_DETECTED: "CAPTCHA_DETECTED",
  SOURCE_RATE_LIMITED: "SOURCE_RATE_LIMITED",
  SOURCE_UNAVAILABLE: "SOURCE_UNAVAILABLE",
  // Pipeline errors
  JOB_NORMALIZATION_FAILED: "JOB_NORMALIZATION_FAILED",
  JOB_VALIDATION_FAILED: "JOB_VALIDATION_FAILED",
  JOB_DEDUPLICATION_FAILED: "JOB_DEDUPLICATION_FAILED",
  PIPELINE_INSERT_FAILED: "PIPELINE_INSERT_FAILED",
  // Scheduled scan errors
  SCHEDULED_JOB_INVALID: "SCHEDULED_JOB_INVALID",
  PORTAL_SELECTION_INVALID: "PORTAL_SELECTION_INVALID",
  PORTAL_NOT_FOUND: "PORTAL_NOT_FOUND",
  PORTAL_DISABLED: "PORTAL_DISABLED",
  SCAN_EXECUTION_FAILED: "SCAN_EXECUTION_FAILED",
  // Webhook errors
  CALLBACK_URL_INVALID: "CALLBACK_URL_INVALID",
  CALLBACK_VALIDATION_FAILED: "CALLBACK_VALIDATION_FAILED",
  CALLBACK_DELIVERY_FAILED: "CALLBACK_DELIVERY_FAILED",
  CALLBACK_TIMEOUT: "CALLBACK_TIMEOUT",
  CALLBACK_HTTP_ERROR: "CALLBACK_HTTP_ERROR",
  CALLBACK_QUEUE_FAILED: "CALLBACK_QUEUE_FAILED",
});

/**
 * Generate or propagate correlation identifiers across extraction, scanning, and webhook flows.
 *
 * @param {Record<string, unknown>} [seed]
 * @returns {{ traceId: string, requestId: string, scheduledJobId?: string, runId?: string, portalId?: string, eventId?: string }}
 */
export function createCorrelationContext(seed = {}) {
  const randomId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
  const traceId = String(seed.traceId || seed.requestId || randomId("tr")).slice(0, 64);
  const requestId = String(seed.requestId || traceId).slice(0, 64);
  const ctx = { traceId, requestId };
  if (seed.scheduledJobId) ctx.scheduledJobId = String(seed.scheduledJobId).slice(0, 64);
  if (seed.runId) ctx.runId = String(seed.runId).slice(0, 64);
  if (seed.portalId) ctx.portalId = String(seed.portalId).slice(0, 80);
  if (seed.eventId) ctx.eventId = String(seed.eventId).slice(0, 128);
  return ctx;
}

/**
 * Redact sensitive credentials, tokens, cookies, and auth query parameters before logging.
 *
 * @param {unknown} input
 * @returns {string}
 */
export function redactSensitiveText(input) {
  let text = String(input ?? "");
  text = text.replace(
    /([?&](?:callbackToken|token|api_?key|access_?token|auth|secret|password|cookie)=)[^&\s"'<>]+/gi,
    "$1[REDACTED]"
  );
  text = text.replace(
    /(Bearer\s+)[A-Za-z0-9._\-+/=]+/gi,
    "$1[REDACTED]"
  );
  text = text.replace(
    /((?:X-Callback-Token|Authorization|Cookie|Set-Cookie|X-API-Key)\s*[:=]\s*)[^\r\n,;]+/gi,
    "$1[REDACTED]"
  );
  return text.slice(0, 500);
}

/**
 * Map an error or HTTP status to a stable structured error code.
 *
 * @param {unknown} err
 * @param {string} [fallback]
 * @returns {string}
 */
export function classifyErrorCode(err, fallback = ERROR_CODES.EXTRACTION_ENGINE_FAILURE) {
  const existingCode = err && typeof err === "object" ? String(err.code || "") : "";
  if (existingCode && existingCode in ERROR_CODES) return existingCode;

  if (existingCode === "INVALID_URL" || existingCode === "URL_NOT_ALLOWED") {
    return ERROR_CODES.SOURCE_URL_INVALID;
  }
  if (existingCode === "INVALID_SCHEMA") return ERROR_CODES.EXTRACTION_SCHEMA_INVALID;
  if (existingCode === "INVALID_SELECTOR") return ERROR_CODES.EXTRACTION_SELECTOR_INVALID;
  if (existingCode === "NAVIGATION_TIMEOUT") return ERROR_CODES.EXTRACTION_TIMEOUT;
  if (existingCode === "BROWSER_FAILURE") return ERROR_CODES.EXTRACTION_ENGINE_FAILURE;

  const status = err && typeof err === "object" ? Number(err.status || err.statusCode || 0) : 0;
  if (status === 403) return ERROR_CODES.SOURCE_ACCESS_DENIED;
  if (status === 429) return ERROR_CODES.SOURCE_RATE_LIMITED;
  if (status === 408) return ERROR_CODES.EXTRACTION_TIMEOUT;
  if (status >= 500) return ERROR_CODES.SOURCE_UNAVAILABLE;

  const msg = err instanceof Error ? err.message : String(err || "");
  if (/timeout|aborted/i.test(msg)) return ERROR_CODES.EXTRACTION_TIMEOUT;
  if (/captcha|recaptcha|hcaptcha/i.test(msg)) return ERROR_CODES.CAPTCHA_DETECTED;
  if (/cloudflare|incapsula|bot challenge/i.test(msg)) return ERROR_CODES.BOT_CHALLENGE_DETECTED;
  if (/rate limit|429/i.test(msg)) return ERROR_CODES.SOURCE_RATE_LIMITED;
  if (/403|forbidden|access denied/i.test(msg)) return ERROR_CODES.SOURCE_ACCESS_DENIED;
  return fallback;
}

/**
 * Invoke an optional observability callback safely so logging failures never throw or loop.
 *
 * @param {Function | undefined} hook
 * @param {Record<string, unknown>} payload
 * @returns {Promise<void>}
 */
export async function safeEmitEvent(hook, payload) {
  if (typeof hook !== "function") return;
  try {
    await hook(payload);
  } catch {
    // Logging failure must never break execution or trigger recursive error recording
  }
}

/**
 * Extract safe hostname from a URL for traffic logs without leaking sensitive paths/queries.
 *
 * @param {string} rawUrl
 * @returns {string}
 */
export function safeDomainFromUrl(rawUrl) {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return "unknown";
  }
}
