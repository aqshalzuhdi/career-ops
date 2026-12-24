import test from "node:test";
import assert from "node:assert/strict";
import { getStablePortalId, hashExtractionSchema, normalizePortalExtraction } from "../lib/extraction/schema.mjs";
import { validateExtractionSchema, validateSelectorSyntax } from "../lib/extraction/schema-validator.mjs";
import { applyTransforms, resolveSafeUrl } from "../lib/extraction/value-transformer.mjs";
import { extractListingRecords, extractNextPageUrl } from "../lib/extraction/selector-engine.mjs";
import { validateExtractionUrl } from "../lib/extraction/extraction-runner.mjs";
import genericWebProvider from "../providers/z-generic-jobposting.mjs";

test("getStablePortalId preserves explicit id and hashes legacy entries deterministically", () => {
  assert.equal(getStablePortalId({ id: "portal_acme_001", name: "Acme" }), "portal_acme_001");
  const a = getStablePortalId({ name: "MakaryoHub", careers_url: "https://makaryohub.com/loker/pasuruan", provider: "generic-web" });
  const b = getStablePortalId({ name: "  makaryohub  ", careers_url: "https://makaryohub.com/loker/pasuruan", provider: "GENERIC-WEB" });
  assert.equal(a, b);
  assert.match(a, /^portal_[a-f0-9]{12}$/);
  assert.ok(hashExtractionSchema({ mode: "schema" }).length === 16);
});

test("validateExtractionSchema enforces required title/url and rejects disallowed code/transforms", () => {
  const valid = validateExtractionSchema({
    mode: "schema",
    engine: "auto",
    listing: {
      url: "https://example.com/careers",
      item_selector: ".job-card",
      fields: {
        title: { label: "Title", selector: ".title", strategy: "text", type: "string", target: "title", required: true },
        job_url: { label: "URL", selector: "a", strategy: "attribute", attribute: "href", type: "url", target: "url", required: true },
      },
    },
  });
  assert.equal(valid.valid, true);

  const missingTargets = validateExtractionSchema({
    mode: "schema",
    engine: "http",
    listing: {
      url: "https://example.com/careers",
      item_selector: ".job-card",
      fields: {
        dept: { selector: ".dept", strategy: "text", type: "string", target: "department" },
      },
    },
  });
  assert.equal(missingTargets.valid, false);
  assert.ok(missingTargets.errors.some((e) => e.includes('"title"')));
  assert.ok(missingTargets.errors.some((e) => e.includes('"url"')));

  const badTransform = validateExtractionSchema({
    mode: "schema",
    listing: {
      url: "https://example.com/careers",
      item_selector: ".card",
      fields: {
        title: { selector: ".t", strategy: "text", type: "string", target: "title", transform: ["execute_js"] },
        url: { selector: "a", strategy: "attribute", attribute: "href", type: "url", target: "url" },
      },
    },
  });
  assert.equal(badTransform.valid, false);

  assert.equal(validateSelectorSyntax("eval(1)").valid, false);
  assert.equal(validateSelectorSyntax(".job-card[data-id='1'").valid, false);
  assert.equal(validateExtractionSchema({ mode: "default" }).valid, true);
});

test("applyTransforms handles allowlisted declarative operations safely", () => {
  assert.equal(applyTransforms("  Hello   World \n ", ["trim", "normalize_whitespace", "lowercase"]), "hello world");
  assert.equal(resolveSafeUrl("/jobs/123", "https://example.com/careers"), "https://example.com/jobs/123");
  assert.equal(resolveSafeUrl("javascript:alert(1)", "https://example.com"), "");
  assert.equal(applyTransforms("IDR 8,500,000", ["parse_number"]), 8500000);
  assert.equal(applyTransforms("Posted: 2026-12-20T10:00:00Z", [{ op: "regex_extract", pattern: "(\\d{4}-\\d{2}-\\d{2})" }, "parse_date"]), "2026-12-20");
  assert.equal(applyTransforms("Full Time", [{ op: "map_value", map: { "full time": "full_time" } }]), "full_time");
  assert.equal(applyTransforms("<script>x()</script><b>Senior Dev</b>", ["strip_html", "trim"]), "Senior Dev");
});

test("validateExtractionUrl blocks SSRF targets", () => {
  assert.equal(validateExtractionUrl("https://example.com/careers").ok, true);
  assert.equal(validateExtractionUrl("http://localhost:3000/admin").ok, false);
  assert.equal(validateExtractionUrl("http://127.0.0.1/status").ok, false);
  assert.equal(validateExtractionUrl("http://169.254.169.254/latest/meta-data/").ok, false);
  assert.equal(validateExtractionUrl("http://192.168.1.1/").ok, false);
  assert.equal(validateExtractionUrl("file:///etc/passwd").ok, false);
});

test("selector-engine extracts canonical Jobs and custom fields from listing HTML and resolves pagination", () => {
  const html = `
    <div class="job-list">
      <article class="job-card">
        <h2 class="job-title">  Backend   Engineer </h2>
        <span class="job-location">Pasuruan</span>
        <span class="salary">IDR 9-12 jt</span>
        <a class="details" href="/jobs/backend-1">Apply</a>
      </article>
      <article class="job-card">
        <h2 class="job-title">QA Automation</h2>
        <span class="job-location">Surabaya</span>
        <a class="details" href="/jobs/qa-2">Apply</a>
      </article>
    </div>
    <a class="next-page" href="/careers?page=2">Next</a>
  `;

  const schema = normalizePortalExtraction({
    mode: "schema",
    engine: "http",
    listing: {
      url: "https://example.com/careers",
      item_selector: ".job-card",
      fields: {
        title: { label: "Title", selector: ".job-title", strategy: "text", type: "string", target: "title", required: true, transform: ["trim", "normalize_whitespace"] },
        location: { label: "Location", selector: ".job-location", strategy: "text", type: "string", target: "location" },
        url: { label: "URL", selector: "a.details", strategy: "attribute", attribute: "href", type: "url", target: "url", required: true, transform: ["resolve_url"] },
        salary: { label: "Salary", selector: ".salary", strategy: "text", type: "string", target: "custom" },
      },
    },
    pagination: { strategy: "next_link", selector: "a.next-page", max_pages: 3 },
  });

  const res = extractListingRecords(html, schema, "https://example.com/careers", "Acme Corp");
  assert.equal(res.matchedElements, 2);
  assert.equal(res.items[0].valid, true);
  assert.equal(res.items[0].job.title, "Backend Engineer");
  assert.equal(res.items[0].job.url, "https://example.com/jobs/backend-1");
  assert.equal(res.items[0].job.location, "Pasuruan");
  assert.equal(res.items[0].job.company, "Acme Corp");
  assert.equal(res.items[0].custom.salary, "IDR 9-12 jt");

  const nextUrl = extractNextPageUrl(html, schema.pagination, "https://example.com/careers");
  assert.equal(nextUrl, "https://example.com/careers?page=2");
});

test("generic-web provider supports schema mode and preserves legacy JSON-LD behavior", async () => {
  const entryWithSchema = {
    name: "Example Co",
    careers_url: "https://example.com/careers",
    provider: "generic-web",
    extraction: {
      mode: "schema",
      engine: "http",
      listing: {
        url: "https://example.com/careers",
        item_selector: ".job-row",
        fields: {
          title: { selector: ".t", strategy: "text", type: "string", target: "title", required: true },
          url: { selector: "a", strategy: "attribute", attribute: "href", type: "url", target: "url", required: true },
        },
      },
      pagination: { strategy: "none", max_pages: 1 },
    },
  };

  const schemaJobs = await genericWebProvider.fetch(entryWithSchema, {
    fetchText: async () => `<div class="job-row"><span class="t">Node Dev</span><a href="/j/1">Go</a></div>`,
  });
  assert.equal(schemaJobs.length, 1);
  assert.equal(schemaJobs[0].title, "Node Dev");
  assert.equal(schemaJobs[0].url, "https://example.com/j/1");

  const legacyJobs = await genericWebProvider.fetch(
    { name: "Legacy Co", careers_url: "https://legacy.example/careers", provider: "generic-web" },
    {
      fetchText: async () => `<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title: "Legacy Role", url: "https://legacy.example/jobs/9" })}</script>`,
    }
  );
  assert.equal(legacyJobs.length, 1);
  assert.equal(legacyJobs[0].title, "Legacy Role");
});
