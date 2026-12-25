import test from "node:test";
import assert from "node:assert/strict";
import { analyzePortalUrl } from "../lib/extraction/url-analyzer.mjs";

const LISTING_HTML = `<!doctype html>
<html lang="en">
<head>
  <title>Careers at Acme</title>
  <meta name="description" content="Join our engineering team." />
  <link rel="canonical" href="https://example.com/careers" />
</head>
<body>
  <article class="job-card">
    <h3><a href="/jobs/1">Backend Engineer</a></h3>
    <span class="location">Surabaya</span>
    <span class="salary">IDR 12M</span>
  </article>
  <article class="job-card">
    <h3><a href="/jobs/2">Frontend Engineer</a></h3>
    <span class="location">Jakarta</span>
  </article>
  <article class="job-card">
    <h3><a href="/jobs/3">QA Engineer</a></h3>
    <span class="location">Remote</span>
  </article>
  <a href="/careers?page=2">Next Page</a>
  <a href="https://other.example/apply/1">Apply Now</a>
  <button type="submit">Submit Application</button>
  <button type="button">Load More</button>
</body>
</html>`;

test("analyzePortalUrl detects metadata, listing classification, repeated regions, fields, and actions", async () => {
  const report = await analyzePortalUrl({
    startUrl: "https://example.com/careers",
    portalId: "portal_acme",
    fetchPage: async (url) => ({ html: LISTING_HTML, finalUrl: url, httpStatus: 200, engine: "http" }),
  });

  assert.equal(report.status, "completed");
  assert.equal(report.page.title, "Careers at Acme");
  assert.equal(report.page.metaDescription, "Join our engineering team.");
  assert.equal(report.page.canonicalUrl, "https://example.com/careers");
  assert.equal(report.page.lang, "en");
  assert.equal(report.page.pageType, "listing");
  assert.ok(report.candidateContainers.length >= 1);
  assert.equal(report.candidateContainers[0].matchCount, 3);
  assert.ok(report.candidateFields.some((f) => f.suggestedTarget === "title"));
  assert.ok(report.candidateFields.some((f) => f.suggestedTarget === "url"));
  assert.ok(report.candidateFields.some((f) => f.key === "location"));
  assert.ok(report.candidateFields.some((f) => f.key === "salary" && f.suggestedTarget === "custom"));

  const nextAct = report.actions.find((a) => a.label === "Next Page");
  assert.equal(nextAct.category, "pagination");
  assert.equal(nextAct.classification, "safe_navigation");

  const applyAct = report.actions.find((a) => a.label === "Apply Now");
  assert.equal(applyAct.classification, "blocked");

  const submitAct = report.actions.find((a) => a.label === "Submit Application");
  assert.equal(submitAct.category, "form_submit");
  assert.equal(submitAct.classification, "blocked");

  const loadMoreAct = report.actions.find((a) => a.label === "Load More");
  assert.equal(loadMoreAct.category, "load_more");
  assert.equal(loadMoreAct.classification, "safe_disclosure");
});

test("analyzePortalUrl rejects SSRF/localhost startUrl", async () => {
  await assert.rejects(
    () => analyzePortalUrl({ startUrl: "http://127.0.0.1:8080/internal" }),
    (err) => err.code === "SOURCE_URL_INVALID"
  );
});

test("analyzePortalUrl reports CAPTCHA challenge honestly without bypassing", async () => {
  const report = await analyzePortalUrl({
    startUrl: "https://example.com/careers",
    fetchPage: async (url) => ({
      html: "<html><title>Attention Required</title><body>Please verify you are human (captcha)</body></html>",
      finalUrl: url,
      httpStatus: 403,
      engine: "http",
    }),
  });
  assert.equal(report.status, "warning");
  assert.equal(report.page.accessStatus, "challenge_detected");
  assert.ok(report.warnings.some((w) => w.includes("CAPTCHA")));
});
