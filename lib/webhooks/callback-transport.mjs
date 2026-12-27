import net from "node:net";

function isPrivateOrLoopbackIp(host) {
  const clean = String(host || "").replace(/^\[|\]$/g, "").toLowerCase();
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }
  if (net.isIPv6(clean)) {
    return clean === "::1" || clean.startsWith("fc") || clean.startsWith("fd") || clean.startsWith("fe80");
  }
  return false;
}

/**
 * SSRF-safe validation for outbound webhook callback URLs.
 * Mirrors web/src/lib/public-api-v1.ts validateCallbackUrl().
 *
 * @param {unknown} raw
 * @param {{ allowPrivate?: boolean }} [opts]
 * @returns {string | null}
 */
export function validateWebhookUrl(raw, opts = {}) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const allowPrivate = opts.allowPrivate ?? process.env.CAREER_OPS_ALLOW_PRIVATE_CALLBACK === "1";
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    if (!allowPrivate) {
      if (
        host === "localhost" ||
        host.endsWith(".localhost") ||
        host.endsWith(".local") ||
        host === "metadata.google.internal" ||
        host === "169.254.169.254" ||
        isPrivateOrLoopbackIp(host)
      ) {
        return null;
      }
    }
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * Redact callbackToken query parameter before logging or returning URLs.
 *
 * @param {string} rawUrl
 * @returns {string}
 */
export function redactCallbackUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.searchParams.has("callbackToken")) {
      u.searchParams.set("callbackToken", "[REDACTED]");
    }
    return u.toString();
  } catch {
    return String(rawUrl || "").replace(/callbackToken=[^&]+/gi, "callbackToken=[REDACTED]");
  }
}

/**
 * Append callbackToken query parameter for compatibility with existing receivers.
 *
 * @param {string} callbackUrl
 * @param {string} [callbackToken]
 * @returns {string}
 */
export function buildCallbackTarget(callbackUrl, callbackToken) {
  if (!callbackToken) return callbackUrl;
  try {
    const u = new URL(callbackUrl);
    if (!u.searchParams.has("callbackToken")) {
      u.searchParams.set("callbackToken", callbackToken);
    }
    return u.toString();
  } catch {
    return callbackUrl;
  }
}

/**
 * Determine if a webhook delivery HTTP status should be retried.
 * Retries network errors (0), timeouts (408), rate limits (429), and 5xx.
 *
 * @param {number} status
 * @returns {boolean}
 */
export function isRetryableWebhookStatus(status) {
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/**
 * Deliver a JSON callback POST preserving existing v1 callback auth headers and 30s timeout.
 *
 * @param {object} params
 * @param {string} params.callbackUrl
 * @param {Record<string, unknown>} params.payload
 * @param {string} [params.callbackToken]
 * @param {string} [params.eventId]
 * @param {string} [params.eventType]
 * @param {number} [params.timeoutMs]
 * @param {boolean} [params.allowPrivate]
 * @returns {Promise<{ ok: boolean, status: number, preview: string, error?: string }>}
 */
export async function sendCallbackRequest({
  callbackUrl,
  payload,
  callbackToken,
  eventId,
  eventType,
  timeoutMs = 30_000,
  allowPrivate,
}) {
  const safeUrl = validateWebhookUrl(callbackUrl, { allowPrivate });
  if (!safeUrl) {
    return {
      ok: false,
      status: 0,
      preview: "",
      error: "Invalid or disallowed callback URL (SSRF check failed).",
    };
  }

  const target = buildCallbackTarget(safeUrl, callbackToken);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(target, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        ...(callbackToken ? { "X-Callback-Token": callbackToken } : {}),
        ...(eventId ? { "Idempotency-Key": eventId } : {}),
        ...(eventType ? { "X-Callback-Event": eventType } : {}),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (res.status >= 300 && res.status < 400) {
      return {
        ok: false,
        status: res.status,
        preview: "",
        error: `Redirect rejected for callback security (HTTP ${res.status}).`,
      };
    }

    const text = await res.text().catch(() => "");
    const preview = text.slice(0, 4000);

    // Google Apps Script ContentService always responds HTTP 200 even on auth/validation errors.
    let bodyFailed = false;
    let bodyStatus = res.status;
    let bodyError = "";
    if (res.ok) {
      const trimmed = text.trim();
      if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            const codeNum = Number(parsed.code);
            if (parsed.status === false || parsed.ok === false || (Number.isFinite(codeNum) && codeNum >= 400)) {
              bodyFailed = true;
              if (Number.isFinite(codeNum) && codeNum >= 400) bodyStatus = codeNum;
              bodyError = String(parsed.message || parsed.error || `Callback rejected by receiver body (code ${bodyStatus})`).slice(0, 300);
            }
          }
        } catch {
          // non-JSON 2xx body remains accepted
        }
      }
    }

    const ok = res.ok && !bodyFailed;
    return {
      ok,
      status: bodyFailed ? bodyStatus : res.status,
      preview,
      ...(ok ? {} : { error: bodyError || `Callback failed (HTTP ${res.status})` }),
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    const message = isAbort
      ? `Request timed out / aborted after ${Math.round(timeoutMs / 1000)}s.`
      : err instanceof Error
        ? err.message
        : "Network error";
    return {
      ok: false,
      status: 0,
      preview: "",
      error: message,
    };
  } finally {
    clearTimeout(timer);
  }
}
