import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCallbackTarget,
  isRetryableWebhookStatus,
  redactCallbackUrl,
  validateWebhookUrl,
} from "../lib/webhooks/callback-transport.mjs";
import { buildEventId, buildScheduledScanWebhookEvents } from "../lib/webhooks/webhook-payload-builder.mjs";
import { decryptCallbackToken, encryptCallbackToken } from "../lib/webhooks/webhook-delivery.mjs";
import { normalizeDescriptionToSections } from "../lib/webhooks/description-normalizer.mjs";

test("validateWebhookUrl enforces SSRF rules and blocks credentials", () => {
  assert.ok(validateWebhookUrl("https://hooks.example.com/career-ops"));
  assert.equal(validateWebhookUrl("http://localhost:3000/hook"), null);
  assert.equal(validateWebhookUrl("http://127.0.0.1/hook"), null);
  assert.equal(validateWebhookUrl("http://169.254.169.254/latest/meta-data/"), null);
  assert.equal(validateWebhookUrl("http://192.168.10.5/hook"), null);
  assert.equal(validateWebhookUrl("https://user:pass@hooks.example.com/hook"), null);
  assert.equal(validateWebhookUrl("ftp://hooks.example.com/hook"), null);
});

test("redactCallbackUrl hides callbackToken query parameter", () => {
  const raw = "https://hooks.example.com/cb?callbackToken=whsec_secret123&foo=bar";
  const redacted = redactCallbackUrl(raw);
  assert.ok(!redacted.includes("whsec_secret123"));
  assert.ok(redacted.includes("foo=bar"));
  assert.ok(buildCallbackTarget("https://hooks.example.com/cb", "tok_abc").includes("callbackToken=tok_abc"));
});

test("isRetryableWebhookStatus retries 0, 408, 429, 5xx and rejects permanent 4xx", () => {
  assert.equal(isRetryableWebhookStatus(0), true);
  assert.equal(isRetryableWebhookStatus(408), true);
  assert.equal(isRetryableWebhookStatus(429), true);
  assert.equal(isRetryableWebhookStatus(500), true);
  assert.equal(isRetryableWebhookStatus(503), true);
  assert.equal(isRetryableWebhookStatus(400), false);
  assert.equal(isRetryableWebhookStatus(401), false);
  assert.equal(isRetryableWebhookStatus(404), false);
});

test("buildScheduledScanWebhookEvents builds deterministic per_run chunks, per_job, and notifyOnEmpty", () => {
  const idA = buildEventId({ jobId: "scan_1", runId: "run_9", eventType: "scheduled_scan.jobs_matched", chunkIndex: 0 });
  const idB = buildEventId({ jobId: "scan_1", runId: "run_9", eventType: "scheduled_scan.jobs_matched", chunkIndex: 0 });
  assert.equal(idA, idB);

  const jobs = [
    { title: "Dev 1", url: "https://example.com/1" },
    { title: "Dev 2", url: "https://example.com/2" },
    { title: "Dev 3", url: "https://example.com/3" },
  ];
  const chunked = buildScheduledScanWebhookEvents({
    jobId: "scan_1",
    runId: "run_9",
    webhookConfig: { enabled: true, deliveryMode: "per_run", notifyOnEmpty: false },
    jobs,
    chunkSize: 2,
  });
  assert.equal(chunked.length, 2);
  assert.equal(chunked[0].payload.jobs.length, 2);
  assert.equal(chunked[1].payload.jobs.length, 1);

  const perJob = buildScheduledScanWebhookEvents({
    jobId: "scan_1",
    runId: "run_9",
    webhookConfig: { enabled: true, deliveryMode: "per_job", notifyOnEmpty: false },
    jobs,
  });
  assert.equal(perJob.length, 3);
  assert.equal(perJob[0].eventType, "scheduled_scan.job_matched");

  const emptySkip = buildScheduledScanWebhookEvents({
    jobId: "scan_1",
    runId: "run_9",
    webhookConfig: { enabled: true, deliveryMode: "per_run", notifyOnEmpty: false },
    jobs: [],
  });
  assert.equal(emptySkip.length, 0);

  const emptySend = buildScheduledScanWebhookEvents({
    jobId: "scan_1",
    runId: "run_9",
    webhookConfig: { enabled: true, deliveryMode: "per_run", notifyOnEmpty: true },
    jobs: [],
  });
  assert.equal(emptySend.length, 1);
  assert.equal(emptySend[0].eventType, "scheduled_scan.completed");
});

test("encryptCallbackToken and decryptCallbackToken round-trip securely via AES-256-GCM", () => {
  process.env.CAREER_OPS_WEBHOOK_SECRET = "test-secret-key-for-unit-test-only";
  const cipher = encryptCallbackToken("whsec_demo_token_xyz");
  assert.ok(cipher.startsWith("enc:v1:"));
  assert.ok(!cipher.includes("whsec_demo_token_xyz"));
  assert.equal(decryptCallbackToken(cipher), "whsec_demo_token_xyz");
  delete process.env.CAREER_OPS_WEBHOOK_SECRET;
});

test("normalizeDescriptionToSections splits multi-delimiter HTML and strips residual tags", () => {
  const html =
    "<p>Safely load and unload goods to and from trucks or containers.<br /> " +
    "Move, stack, and arrange goods within the warehouse-area according to the designated layout.<br /> " +
    "Perform routine checks &amp; daily maintenance on the forklift unit before operation.<br /> " +
    "Maintain cleanliness, orderliness, and safety in the work area (warehouse/factory).</p>";

  const sections = normalizeDescriptionToSections(html, {
    mode: "strict_heading",
    bulletDelimiters: ["•", "-", "*", "·", "<p>", "<br />"],
  });

  assert.equal(sections.length, 1);
  assert.equal(sections[0].items.length, 4);
  assert.equal(sections[0].items[0].item_type, "UNORDERED_LIST");
  assert.equal(
    sections[0].items[0].content,
    "Safely load and unload goods to and from trucks or containers."
  );
  assert.equal(
    sections[0].items[1].content,
    "Move, stack, and arrange goods within the warehouse-area according to the designated layout."
  );
  assert.equal(
    sections[0].items[2].content,
    "Perform routine checks & daily maintenance on the forklift unit before operation."
  );
  assert.equal(
    sections[0].items[3].content,
    "Maintain cleanliness, orderliness, and safety in the work area (warehouse/factory)."
  );
});

test("normalizeDescriptionToSections preserves escaped newline bullets and avoids splitting hyphens", () => {
  const text = "Full-time role for 0-1 year experience\n- Build APIs\n- Write tests";
  const sections = normalizeDescriptionToSections(text, {
    mode: "single_description",
    bulletDelimiters: ["•", "\\n- ", "-"],
  });

  assert.equal(sections.length, 1);
  assert.deepEqual(
    sections[0].items.map((item) => item.content),
    ["Full-time role for 0-1 year experience", "Build APIs", "Write tests"]
  );
});

test("normalizeDescriptionToSections matches heading followed by HTML <br /> and strips <ul><li><p>", () => {
  const html =
    "Experience<br /> Bachelor Degree / S1 | Industrial Engineering, Management, Human Resources<br /> " +
    "Fresh Graduate<br /> <ul> <li> <p>Manage employee administration and databases.</p> </li> " +
    "<li> <p>Handle personnel administration.</p> </li> </ul>";

  const sections = normalizeDescriptionToSections(html, {
    mode: "strict_heading",
    bulletDelimiters: ["•", "\\n- ", "\\n* ", "\\n· ", "<p>", "<li>", "<br />"],
    headings: [
      {
        sectionType: "TEXT",
        itemType: "UNORDERED_LIST",
        title: "Kualifikasi",
        aliases: ["Kualifikasi", "Persyaratan", "Requirements", "Qualifications", "Syarat", "Experience"],
      },
    ],
  });

  assert.equal(sections.length, 1);
  assert.equal(sections[0].title, "Kualifikasi");
  assert.deepEqual(
    sections[0].items.map((item) => item.content),
    [
      "Bachelor Degree / S1 | Industrial Engineering, Management, Human Resources",
      "Fresh Graduate",
      "Manage employee administration and databases.",
      "Handle personnel administration.",
    ]
  );
});

test("normalizeDescriptionToSections auto-detects <ol> as ORDERED_LIST and <ul> as UNORDERED_LIST", () => {
  const html =
    "Experience<br />" +
    "<ul><li><p>Manage employee data.</p></li><li><p>Handle attendance.</p></li></ul>" +
    "<ol><li><p>Submit CV.</p></li><li><p>Attend interview.</p></li></ol>";

  const sections = normalizeDescriptionToSections(html, {
    mode: "strict_heading",
    bulletDelimiters: ["•", "<br />"],
    headings: [
      {
        sectionType: "TEXT",
        itemType: "PARAGRAPH",
        title: "Kualifikasi",
        aliases: ["Experience"],
      },
    ],
  });

  assert.equal(sections.length, 1);
  assert.equal(sections[0].title, "Kualifikasi");
  assert.deepEqual(
    sections[0].items,
    [
      { item_type: "UNORDERED_LIST", content: "Manage employee data.", display_order: 1 },
      { item_type: "UNORDERED_LIST", content: "Handle attendance.", display_order: 2 },
      { item_type: "ORDERED_LIST", content: "Submit CV.", display_order: 3 },
      { item_type: "ORDERED_LIST", content: "Attend interview.", display_order: 4 },
    ]
  );
});

test("sendCallbackRequest treats GAS HTTP 200 JSON error body as failure and 202 JSON as success", async () => {
  const { sendCallbackRequest } = await import("../lib/webhooks/callback-transport.mjs");
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ status: false, code: 401, message: "Invalid callback token." }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    const bad = await sendCallbackRequest({
      callbackUrl: "https://api.asal.my.id/webhook/career-ops",
      payload: { event: "scheduled_scan.jobs_matched" },
    });
    assert.equal(bad.ok, false);
    assert.equal(bad.status, 401);
    assert.match(String(bad.error || ""), /Invalid callback token/i);

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ status: true, code: 202, data: { ok: true, queued: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    const good = await sendCallbackRequest({
      callbackUrl: "https://api.asal.my.id/webhook/career-ops",
      payload: { event: "scheduled_scan.jobs_matched" },
    });
    assert.equal(good.ok, true);
    assert.equal(good.status, 200);
  } finally {
    globalThis.fetch = origFetch;
  }
});
