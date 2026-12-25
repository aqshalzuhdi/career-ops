import test from "node:test";
import assert from "node:assert/strict";
import { runPreviewCrawl } from "../lib/extraction/preview-crawler.mjs";

const HTML = `
<div class="job-card"><span class="t">Backend Dev</span><a href="/jobs/1">View</a><span class="sal">10M</span></div>
<div class="job-card"><span class="t">Frontend Dev</span><a href="/jobs/2">View</a></div>
`;

test("runPreviewCrawl returns bounded raw/normalized/custom/validation records without side effects", async () => {
  const res = await runPreviewCrawl({
    startUrl: "https://example.com/careers",
    defaultCompany: "Acme",
    maxRecords: 5,
    maxPages: 1,
    extraction: {
      mode: "schema",
      engine: "http",
      listing: {
        url: "https://example.com/careers",
        item_selector: ".job-card",
        fields: {
          title: { selector: ".t", strategy: "text", type: "string", target: "title", required: true },
          url: { selector: "a", strategy: "attribute", attribute: "href", type: "url", target: "url", required: true },
          salary: { selector: ".sal", strategy: "text", type: "string", target: "custom" },
        },
      },
      detail: { enabled: false, max_pages: 1, fields: {} },
      pagination: { strategy: "none", max_pages: 1 },
      limits: { max_records: 10, max_detail_pages: 1, request_delay_ms: 200, timeout_ms: 5000, concurrency: 1 },
    },
    fetchText: async () => HTML,
  });

  assert.equal(res.success, true);
  assert.equal(res.mode, "preview_crawl");
  assert.equal(res.stats.recordsSampled, 2);
  assert.equal(res.stats.recordsValid, 2);
  assert.equal(res.records[0].normalized.title, "Backend Dev");
  assert.equal(res.records[0].validation.valid, true);
});

test("runPreviewCrawl rejects SSRF targets", async () => {
  await assert.rejects(
    () => runPreviewCrawl({ startUrl: "http://127.0.0.1:3000/secret", extraction: {} }),
    (err) => err.code === "SOURCE_URL_INVALID"
  );
});
