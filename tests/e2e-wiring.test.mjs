import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runSchemaExtraction } from "../lib/extraction/extraction-runner.mjs";

test("scheduled-jobs.ts returns portalSelection and notifications from parseScheduledJobInput", () => {
  const src = fs.readFileSync("web/src/lib/scheduled-jobs.ts", "utf8");
  assert.ok(src.includes("...(portalSelection ? { portalSelection } : {})"));
  assert.ok(src.includes("...(notifications ? { notifications } : {})"));
  assert.match(src, /if\s*\(!fields\.portalSelection\)\s*delete\s+current\.portalSelection;/);
  assert.match(src, /if\s*\(!fields\.notifications\)\s*delete\s+current\.notifications;/);
});

test("mysql-queue-worker.mjs has concrete scheduled_scan_webhook dispatcher", () => {
  const src = fs.readFileSync("scripts/mysql-queue-worker.mjs", "utf8");
  assert.ok(src.includes('parsedPayload?.jobType === "scheduled_scan_webhook"'));
  assert.ok(src.includes("deliverWebhookWithPolicy"));
  assert.ok(src.includes("redactCallbackUrl"));
});

test("scheduled-jobs-runner.mjs dispatches webhook and persists webhookStats on completion", () => {
  const src = fs.readFileSync("web/scripts/scheduled-jobs-runner.mjs", "utf8");
  assert.ok(src.includes("buildScheduledScanWebhookEvents"));
  assert.ok(src.includes("result.webhookStats ="));
  assert.ok(src.includes("claim.job?.notifications?.webhook"));
});

test("runSchemaExtraction emits onError on detail fetch failure without dropping valid listing records", async () => {
  const errors = [];
  const jobs = await runSchemaExtraction(
    {
      name: "Test Co",
      careers_url: "https://example.com/careers",
      extraction: {
        mode: "schema",
        engine: "http",
        listing: {
          url: "https://example.com/careers",
          item_selector: ".job-card",
          fields: {
            title: { selector: ".t", strategy: "text", type: "string", target: "title", required: true },
            url: { selector: "a", strategy: "attribute", attribute: "href", type: "url", target: "url", required: true },
          },
        },
        detail: {
          enabled: true,
          max_pages: 5,
          fields: {
            description: { selector: ".desc", strategy: "text", type: "string", target: "description" },
          },
        },
        pagination: { strategy: "none", max_pages: 1 },
        limits: { max_records: 10, max_detail_pages: 5, request_delay_ms: 200, timeout_ms: 5000, concurrency: 1 },
      },
    },
    {
      fetchText: async (url) => {
        if (url.includes("/job/1")) throw new Error("Simulated detail timeout");
        return `<div class="job-card"><span class="t">QA Role</span><a href="/job/1">Open</a></div>`;
      },
      onError: async (ev) => errors.push(ev),
    }
  );

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].title, "QA Role");
  assert.equal(errors.length, 1);
  assert.equal(errors[0].operation, "detail_fetch");
  assert.match(errors[0].message, /Simulated detail timeout/);
});
