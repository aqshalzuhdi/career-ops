import crypto from "node:crypto";
import { isRetryableWebhookStatus, redactCallbackUrl, sendCallbackRequest } from "./callback-transport.mjs";
import { ERROR_CODES, createCorrelationContext, redactSensitiveText, safeEmitEvent } from "../extraction/observability.mjs";

export const WEBHOOK_RETRY_BACKOFF_SECONDS = [0, 30, 120, 300];

function resolveEncryptionKey() {
  const secret = String(
    process.env.CAREER_OPS_WEBHOOK_SECRET ||
      process.env.CAREER_OPS_VAULT_KEY ||
      process.env.ENCRYPTION_KEY ||
      ""
  ).trim();
  if (!secret) return null;
  return crypto.createHash("sha256").update(secret).digest();
}

/**
 * Encrypt a callback token at rest using AES-256-GCM when a server secret is configured.
 * Falls back cleanly to a prefixed marker if no server encryption key is present in env.
 *
 * @param {string} plainToken
 * @returns {string}
 */
export function encryptCallbackToken(plainToken) {
  const clean = String(plainToken || "").trim();
  if (!clean) return "";
  const key = resolveEncryptionKey();
  if (!key) {
    throw new Error("Webhook token encryption requires CAREER_OPS_WEBHOOK_SECRET or CAREER_OPS_VAULT_KEY.");
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

/**
 * Decrypt a previously encrypted callback token.
 *
 * @param {string} stored
 * @returns {string}
 */
export function decryptCallbackToken(stored) {
  const raw = String(stored || "").trim();
  if (!raw) return "";
  if (!raw.startsWith("enc:v1:")) return "";
  const parts = raw.split(":");
  if (parts.length !== 5) return "";
  const key = resolveEncryptionKey();
  if (!key) return "";
  try {
    const iv = Buffer.from(parts[2], "base64url");
    const tag = Buffer.from(parts[3], "base64url");
    const data = Buffer.from(parts[4], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

/**
 * Deliver a webhook event and compute retry metadata according to backoff policy.
 *
 * @param {object} params
 * @param {string} params.callbackUrl
 * @param {string} [params.callbackToken]
 * @param {{ eventId: string, eventType: string, payload: Record<string, unknown> }} params.event
 * @param {number} [params.attempt]
 * @param {boolean} [params.allowPrivate]
 * @returns {Promise<{ ok: boolean, status: number, retryable: boolean, nextBackoffSeconds: number, preview: string, error?: string }>}
 */
export async function deliverWebhookWithPolicy({
  callbackUrl,
  callbackToken,
  event,
  attempt = 1,
  allowPrivate,
  correlation = null,
  onTraffic = undefined,
  onError = undefined,
}) {
  const started = Date.now();
  const corr = createCorrelationContext({ ...(correlation || {}), eventId: event?.eventId });
  const redactedUrl = redactCallbackUrl(callbackUrl);
  const res = await sendCallbackRequest({
    callbackUrl,
    callbackToken,
    payload: event.payload,
    eventId: event.eventId,
    eventType: event.eventType,
    allowPrivate,
  });

  const durationMs = Date.now() - started;
  await safeEmitEvent(onTraffic, {
    ...corr,
    category: "webhook",
    method: "POST",
    path: redactedUrl,
    status: res.status,
    durationMs,
    attempt,
    detail: res.ok ? `Webhook delivered (${event.eventType})` : `Webhook failed HTTP ${res.status}`,
  });

  if (res.ok) {
    return {
      ...corr,
      ok: true,
      status: res.status,
      retryable: false,
      nextBackoffSeconds: 0,
      preview: res.preview,
    };
  }

  const retryable = isRetryableWebhookStatus(res.status) && attempt < WEBHOOK_RETRY_BACKOFF_SECONDS.length;
  const nextBackoffSeconds = retryable ? WEBHOOK_RETRY_BACKOFF_SECONDS[attempt] ?? 300 : 0;

  const errorCode =
    /disallowed|invalid/i.test(String(res.error || ""))
      ? ERROR_CODES.CALLBACK_URL_INVALID
      : /timeout|aborted/i.test(String(res.error || ""))
        ? ERROR_CODES.CALLBACK_TIMEOUT
        : res.status >= 400
          ? ERROR_CODES.CALLBACK_HTTP_ERROR
          : ERROR_CODES.CALLBACK_DELIVERY_FAILED;

  await safeEmitEvent(onError, {
    ...corr,
    module: "webhook-delivery",
    operation: "deliver_callback",
    errorCode,
    status: res.status,
    attempt,
    path: redactedUrl,
    message: redactSensitiveText(res.error || `Callback failed (HTTP ${res.status})`),
    severity: retryable ? "warning" : "error",
  });

  return {
    ...corr,
    errorCode,
    ok: false,
    status: res.status,
    retryable,
    nextBackoffSeconds,
    preview: res.preview,
    error: res.error,
  };
}
