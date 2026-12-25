import test from "node:test";
import assert from "node:assert/strict";
import {
  ERROR_CODES,
  classifyErrorCode,
  createCorrelationContext,
  redactSensitiveText,
  safeDomainFromUrl,
  safeEmitEvent,
} from "../lib/extraction/observability.mjs";
import { deliverWebhookWithPolicy } from "../lib/webhooks/webhook-delivery.mjs";

test("createCorrelationContext generates and propagates trace/request IDs", () => {
  const auto = createCorrelationContext({ portalId: "portal_abc", runId: "run_1" });
  assert.match(auto.traceId, /^tr_[a-f0-9]{12}$/);
  assert.equal(auto.requestId, auto.traceId);
  assert.equal(auto.portalId, "portal_abc");
  assert.equal(auto.runId, "run_1");

  const inherited = createCorrelationContext({ traceId: "tr_existing", scheduledJobId: "sj_9", eventId: "evt_2" });
  assert.equal(inherited.traceId, "tr_existing");
  assert.equal(inherited.scheduledJobId, "sj_9");
  assert.equal(inherited.eventId, "evt_2");
});

test("redactSensitiveText strips tokens, auth headers, and cookies", () => {
  const sample = "POST https://cb.example/hook?callbackToken=whsec_123&x=1 Authorization: Bearer secret.jwt.val Cookie: sid=abc";
  const clean = redactSensitiveText(sample);
  assert.ok(!clean.includes("whsec_123"));
  assert.ok(!clean.includes("secret.jwt.val"));
  assert.ok(!clean.includes("sid=abc"));
  assert.ok(clean.includes("[REDACTED]"));
});

test("classifyErrorCode maps statuses and messages to stable TDD error codes", () => {
  assert.equal(classifyErrorCode({ code: "INVALID_URL" }), ERROR_CODES.SOURCE_URL_INVALID);
  assert.equal(classifyErrorCode({ code: "NAVIGATION_TIMEOUT" }), ERROR_CODES.EXTRACTION_TIMEOUT);
  assert.equal(classifyErrorCode({ status: 403 }), ERROR_CODES.SOURCE_ACCESS_DENIED);
  assert.equal(classifyErrorCode({ status: 429 }), ERROR_CODES.SOURCE_RATE_LIMITED);
  assert.equal(classifyErrorCode(new Error("hCaptcha detected on page")), ERROR_CODES.CAPTCHA_DETECTED);
  assert.equal(classifyErrorCode(new Error("request aborted due to timeout")), ERROR_CODES.EXTRACTION_TIMEOUT);
});

test("safeEmitEvent swallows logger exceptions to prevent infinite loops", async () => {
  await safeEmitEvent(() => {
    throw new Error("logger down");
  }, { ok: true });
  assert.equal(safeDomainFromUrl("https://makaryohub.com/loker/pasuruan?token=1"), "makaryohub.com");
});

test("deliverWebhookWithPolicy emits correlated error event on invalid URL without leaking token", async () => {
  const errors = [];
  const res = await deliverWebhookWithPolicy({
    callbackUrl: "http://127.0.0.1:8080/hook?callbackToken=whsec_hide_me",
    callbackToken: "whsec_hide_me",
    event: { eventId: "evt_test_1", eventType: "scheduled_scan.jobs_matched", payload: { ok: true } },
    correlation: { traceId: "tr_hook_1", scheduledJobId: "job_1", runId: "run_1" },
    onError: async (ev) => errors.push(ev),
  });
  assert.equal(res.ok, false);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].traceId, "tr_hook_1");
  assert.equal(errors[0].errorCode, ERROR_CODES.CALLBACK_URL_INVALID);
  assert.ok(!JSON.stringify(errors[0]).includes("whsec_hide_me"));
});
