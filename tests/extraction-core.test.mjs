import test from "node:test";
import assert from "node:assert/strict";
import { getStablePortalId, hashExtractionSchema, normalizePortalExtraction } from "../lib/extraction/schema.mjs";
import { validateExtractionSchema, validateSelectorSyntax } from "../lib/extraction/schema-validator.mjs";
import { applyTransforms, resolveSafeUrl } from "../lib/extraction/value-transformer.mjs";
import { extractListingRecords, extractNextPageUrl, querySelectorAll } from "../lib/extraction/selector-engine.mjs";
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

test("extractListingRecords expands sub_item_selector and inherits parent fields without overriding defaults early", () => {
  const html = `
    <article class="offer-post offer-post-job offer-group">
      <div class="offer-author offer-author-agent">
        <div class="offer-author-meta">
          <h2>SEDJAYA COFFEE</h2>
          <p class="place-line"><span class="place-line-place">Jawa Timur</span></p>
        </div>
      </div>
      <div class="offer-content">
        <div class="account-sections-card">
          <details class="account-section-accordion">
            <summary><a class="offer-title-link" href="/tawaran/external-1">Barista</a><span class="place-line-place">Pasuruan</span></summary>
            <div class="offer-meta"><span class="offer-category">Kuliner</span><span>Posting 22 Des 2026</span></div>
          </details>
          <details class="account-section-accordion">
            <summary><a class="offer-title-link" href="/tawaran/external-2">Kitchen Crew</a><span class="place-line-place">Pasuruan</span></summary>
            <div class="offer-meta"><span class="offer-category">Kuliner</span><span>Posting 16 Des 2026</span></div>
          </details>
        </div>
      </div>
    </article>
    <article class="offer-post offer-post-job">
      <div class="offer-author offer-author-agent">
        <div class="offer-author-meta">
          <h2>KSP Lancar Rogojampi</h2>
          <p class="place-line"><span class="place-line-place">Banyuwangi</span></p>
        </div>
      </div>
      <div class="offer-content">
        <h3><a class="offer-title-link" href="/tawaran/external-3">STAFF ADMIN</a></h3>
        <div class="offer-meta"><span class="offer-category">Keuangan</span><span>Posting 22 Des 2026</span></div>
      </div>
    </article>
  `;

  const schema = normalizePortalExtraction({
    mode: "schema",
    engine: "http",
    listing: {
      url: "https://makaryohub.com/tawaran?jenis=job",
      item_selector: "article.offer-post-job",
      sub_item_selector: "details.account-section-accordion",
      fields: {
        company: { selector: ".offer-author.offer-author-agent .offer-author-meta h2", strategy: "text", type: "string", target: "company", default: "MakaryoHub" },
        title: { selector: "a.offer-title-link", strategy: "text", type: "string", target: "title", required: true },
        url: { selector: "a.offer-title-link", strategy: "attribute", attribute: "href", type: "url", target: "url", required: true },
        location: { selector: ".place-line-place", strategy: "text", type: "string", target: "location" },
        postedAt: { selector: ".offer-meta", strategy: "regex", pattern: "\\d{1,2}\\s+[A-Za-z]{3,}\\s+\\d{4}", type: "string", target: "postedAt" },
      },
    },
  });

  const res = extractListingRecords(html, schema, "https://makaryohub.com/tawaran?jenis=job", "Fallback");
  assert.equal(res.matchedElements, 3);
  assert.equal(res.items.length, 3);
  assert.equal(res.items[0].job.company, "SEDJAYA COFFEE");
  assert.equal(res.items[0].job.title, "Barista");
  assert.equal(res.items[0].job.url, "https://makaryohub.com/tawaran/external-1");
  assert.equal(res.items[0].job.location, "Pasuruan");
  assert.equal(res.items[0].job.postedAt, "22 Des 2026");

  assert.equal(res.items[1].job.company, "SEDJAYA COFFEE");
  assert.equal(res.items[1].job.title, "Kitchen Crew");
  assert.equal(res.items[1].job.url, "https://makaryohub.com/tawaran/external-2");
  assert.equal(res.items[1].job.postedAt, "16 Des 2026");

  assert.equal(res.items[2].job.company, "KSP Lancar Rogojampi");
  assert.equal(res.items[2].job.title, "STAFF ADMIN");
  assert.equal(res.items[2].job.url, "https://makaryohub.com/tawaran/external-3");
  assert.equal(res.items[2].job.location, "Banyuwangi");
});

test("buildPaginationUrl supports page_path templates, trailing /1 paths, and page_parameter queries", async () => {
  const { buildPaginationUrl } = await import("../lib/extraction/extraction-runner.mjs");
  assert.equal(
    buildPaginationUrl("https://example.com/jobs?sort=new", { strategy: "page_parameter", param: "page" }, 2),
    "https://example.com/jobs?sort=new&page=2"
  );
  assert.equal(
    buildPaginationUrl("https://makaryohub.com/tawaran?jenis=job", { strategy: "page_path", path_template: "/tawaran/halaman/{page}" }, 2),
    "https://makaryohub.com/tawaran/halaman/2?jenis=job"
  );
  assert.equal(
    buildPaginationUrl("https://example.com/pages/1", { strategy: "page_path", path_template: "" }, 3),
    "https://example.com/pages/3"
  );
  assert.equal(
    validateExtractionSchema({
      mode: "schema",
      listing: {
        url: "https://example.com/pages/1",
        item_selector: ".job",
        fields: {
          title: { selector: ".t", strategy: "text", type: "string", target: "title" },
          url: { selector: "a", strategy: "attribute", attribute: "href", type: "url", target: "url" },
        },
      },
      pagination: { strategy: "page_path", path_template: "/pages/missing-placeholder", max_pages: 3 },
    }).valid,
    false
  );
});

test("querySelectorAll supports generic :not(...) pseudo-class selectors safely", () => {
  const html = `
    <div class="offer-actions card-actions">
      <a class="offer-action primary" aria-label="Kirim Lamaran" href="mailto:career@esasampoerna.com">
        <span class="offer-action-label-full">Kirim Lamaran</span>
      </a>
      <a class="offer-action" aria-label="Lihat Sumber" href="https://www.jatimloker.com/2026/12/esa-sampoerna-group-loker-surabaya.html">
        <span class="offer-action-label-full">Lihat Sumber</span>
      </a>
      <a class="offer-action disabled" aria-label="Arsip" href="https://example.com/archive">
        <span>Arsip</span>
      </a>
    </div>
  `;

  const applyMatches = querySelectorAll(html, "a.offer-action.primary");
  assert.equal(applyMatches.length, 1);
  assert.equal(applyMatches[0].attrs.href, "mailto:career@esasampoerna.com");

  const nonPrimary = querySelectorAll(html, "a.offer-action:not(.primary)");
  assert.equal(nonPrimary.length, 2);
  assert.equal(nonPrimary[0].attrs.href, "https://www.jatimloker.com/2026/12/esa-sampoerna-group-loker-surabaya.html");

  const sourceOnly = querySelectorAll(html, "div.offer-actions a.offer-action:not(.primary, .disabled)");
  assert.equal(sourceOnly.length, 1);
  assert.equal(sourceOnly[0].attrs.href, "https://www.jatimloker.com/2026/12/esa-sampoerna-group-loker-surabaya.html");

  const chainedNot = querySelectorAll(html, 'a.offer-action:not([href^="mailto:"]):not(.disabled)');
  assert.equal(chainedNot.length, 1);
  assert.equal(chainedNot[0].attrs["aria-label"], "Lihat Sumber");

  const quotedSpaceNot = querySelectorAll(html, 'a.offer-action:not([aria-label="Kirim Lamaran"], [aria-label="Arsip"])');
  assert.equal(quotedSpaceNot.length, 1);
  assert.equal(quotedSpaceNot[0].attrs["aria-label"], "Lihat Sumber");

  // Ensure deeply nested :not() does not crash or hang
  const nested = querySelectorAll(html, "a.offer-action:not(:not(:not(:not(:not(.primary)))))");
  assert.ok(Array.isArray(nested));
});

test("pagination.max_pages allows up to 100 and rejects values above 100", () => {
  const baseSchema = {
    mode: "schema",
    listing: {
      url: "https://makaryohub.com/tawaran?jenis=job",
      item_selector: ".offer-card",
      fields: {
        title: { selector: "a.offer-title-link", strategy: "text", type: "string", target: "title" },
        url: { selector: "a.offer-title-link", strategy: "attribute", attribute: "href", type: "url", target: "url" },
      },
    },
  };

  const valid100 = validateExtractionSchema({
    ...baseSchema,
    pagination: { strategy: "page_path", path_template: "/tawaran/halaman/{page}", max_pages: 100 },
  });
  assert.equal(valid100.valid, true);

  const normalized100 = normalizePortalExtraction({
    ...baseSchema,
    pagination: { strategy: "page_path", path_template: "/tawaran/halaman/{page}", max_pages: 100 },
  });
  assert.equal(normalized100.pagination.max_pages, 100);

  const clampedOver = normalizePortalExtraction({
    ...baseSchema,
    pagination: { strategy: "page_path", path_template: "/tawaran/halaman/{page}", max_pages: 150 },
  });
  assert.equal(clampedOver.pagination.max_pages, 100);

  const invalid101 = validateExtractionSchema({
    ...baseSchema,
    pagination: { strategy: "page_path", path_template: "/tawaran/halaman/{page}", max_pages: 101 },
  });
  assert.equal(invalid101.valid, false);
});

test("http_json engine unwraps ASP.NET WebMethod [space2] payload and maps JSON fields", async () => {
  const { renderBodyTemplate, unwrapJsonPayload, extractJsonRecords } = await import("../lib/extraction/http-json-engine.mjs");

  const body = renderBodyTemplate(
    '{"advFilter":{"NeedJobList":"Y","pageNumber":{{page}},"PageSize":{{pageSize}}}}',
    { pageNum: 2, pageSize: 25 }
  );
  assert.deepEqual(JSON.parse(body), {
    advFilter: { NeedJobList: "Y", pageNumber: 2, PageSize: 25 },
  });

  const mockResponse = {
    d: JSON.stringify({ MsgCode: 0, MsgDesc: null })
      + "[space2]"
      + JSON.stringify({
        ListJob: [
          {
            JobCode: "INF-001",
            JobTitle: "IT Software Engineer",
            CityName: "Pasuruan",
            PostDate: "2026-12-20",
            JobDesc2: "<p>Build internal systems.</p>",
          },
          {
            JobCode: "INF-002",
            JobTitle: "Backend Developer",
            CityName: "Surabaya",
            PostDate: "2026-12-21",
            JobDesc2: "<p>Maintain APIs.</p>",
          },
        ],
      }),
  };

  const unwrapped = unwrapJsonPayload(mockResponse, {
    root_path: "d",
    split_delimiter: "[space2]",
    items_path: "ListJob",
  });
  assert.equal(unwrapped.segmentCount, 2);
  assert.equal(unwrapped.items.length, 2);

  const schema = normalizePortalExtraction({
    mode: "schema",
    engine: "http_json",
    request: {
      method: "POST",
      url: "https://career.indofood.com/default.aspx/OnGetAdvFilter",
      body_template: '{"advFilter":{"pageNumber":{{page}},"PageSize":{{pageSize}}}}',
      page_size: 20,
    },
    response_unwrap: {
      root_path: "d",
      split_delimiter: "[space2]",
      items_path: "ListJob",
    },
    listing: {
      url: "https://career.indofood.com/vacancy.aspx",
      item_selector: "",
      fields: {
        title: { selector: "JobTitle", strategy: "text", type: "string", target: "title", required: true, transform: ["trim"] },
        url: { selector: "JobCode", strategy: "regex", pattern: "https://career.indofood.com/vacancy.aspx?id={{JobCode}}", type: "url", target: "url", required: true, transform: ["resolve_url"] },
        location: { selector: "CityName", strategy: "text", type: "string", target: "location", transform: ["trim"] },
        description: { selector: "JobDesc2", strategy: "html_to_text", type: "string", target: "description", transform: ["trim"] },
      },
    },
  });

  const validation = validateExtractionSchema(schema);
  assert.equal(validation.valid, true);

  const extracted = extractJsonRecords(mockResponse, schema, "https://career.indofood.com/vacancy.aspx", "Indofood");
  assert.equal(extracted.matchedElements, 2);
  assert.equal(extracted.items[0].valid, true);
  assert.equal(extracted.items[0].job.title, "IT Software Engineer");
  assert.equal(extracted.items[0].job.url, "https://career.indofood.com/vacancy.aspx?id=INF-001");
  assert.equal(extracted.items[0].job.location, "Pasuruan");
  assert.equal(extracted.items[0].job.description, "Build internal systems.");
  assert.ok(extracted.detectedKeys.includes("JobTitle"));
});

test("safeJsonParse handles legacy ASP.NET escaped HTML characters (<, >, &) in Indofood response", async () => {
  const { safeJsonParse, unwrapJsonPayload } = await import("../lib/extraction/http-json-engine.mjs");
  const inner = JSON.stringify({ MsgCode: 0 }) + "[space2]" + JSON.stringify({
    ListAdvFilterJob: [{
      JobID: 16025,
      JobCode: "FID-00000702",
      JobPositionName: "Human Resources Staff",
      CityName: "Purwakarta",
      JobDivisionName: "ICBP - Food Ingredient",
      JobDesc2: "<p>Test &amp; OK</p>",
    }],
  });
  const payload = JSON.stringify({ d: inner })
    .replace("<p>", "\\<p\\>")
    .replace("</p>", "\\</p\\>")
    .replace("&amp;", "\\&amp;");
  const parsed = safeJsonParse(payload);
  const unwrapped = unwrapJsonPayload(parsed, { root_path: "d", split_delimiter: "[space2]", items_path: "ListAdvFilterJob" });
  assert.equal(unwrapped.segmentCount, 2);
  assert.equal(unwrapped.items.length, 1);
  assert.equal(unwrapped.items[0].JobPositionName, "Human Resources Staff");
});

test("http_json text template renders {{CityList}}, {{PropinsiList}} without URL-encoding spaces", async () => {
  const { extractJsonRecords } = await import("../lib/extraction/http-json-engine.mjs");
  const mock = {
    d: JSON.stringify({ MsgCode: 0 }) + "[space2]" + JSON.stringify({
      ListAdvFilterJob: [{
        JobCode: "FID-00000702",
        JobPositionName: "Human Resources Staff",
        CityList: "Purwakarta",
        PropinsiList: "Jawa Barat",
      }],
    }),
  };
  const extracted = extractJsonRecords(mock, {
    response_unwrap: { root_path: "d", split_delimiter: "[space2]", segment_index: 1, items_path: "ListAdvFilterJob" },
    listing: {
      fields: {
        title: { selector: "JobPositionName", strategy: "text", target: "title", required: true, transform: ["trim"] },
        url: { selector: "JobCode", strategy: "regex", pattern: "https://career.indofood.com/vacancy.aspx?id={{JobCode}}", type: "url", target: "url", required: true, transform: ["resolve_url"] },
        location: { selector: "CityList, PropinsiList", strategy: "regex", pattern: "{{CityList}}, {{PropinsiList}}", type: "string", target: "location", transform: ["trim", "normalize_whitespace"] },
      },
    },
  }, "https://career.indofood.com/vacancy.aspx", "Indofood");
  assert.equal(extracted.items[0].valid, true);
  assert.equal(extracted.items[0].job.location, "Purwakarta, Jawa Barat");
  assert.equal(extracted.items[0].job.url, "https://career.indofood.com/vacancy.aspx?id=FID-00000702");
});

test("applyTransforms regex_replace strips HTML tags while preserving <br />", () => {
  const raw = "Major Sr. High School - IPS<br /> Experience Fresh Graduate<br /> <ul><li><p>Load goods</p></li><li><p>Maintain warehouse</p></li></ul>";
  const cleaned = applyTransforms(raw, [
    { op: "regex_replace", pattern: "<(?!\\/?br\\b)[^>]+>", replace: "", flags: "gi" },
    "normalize_whitespace",
  ]);
  assert.equal(cleaned, "Major Sr. High School - IPS<br /> Experience Fresh Graduate<br /> Load goodsMaintain warehouse");

  const validation = validateExtractionSchema({
    engine: "http_json",
    request: { url: "https://career.indofood.com/default.aspx/OnGetAdvFilter", method: "POST" },
    listing: {
      item_selector: "",
      fields: {
        title: { target: "title", selector: "JobTitle", strategy: "text", type: "string", required: true },
        url: { target: "url", selector: "JobID", strategy: "regex", pattern: "https://example.com/?id={{JobID}}", type: "url", required: true },
        description: {
          target: "description",
          selector: "JobDesc",
          strategy: "text",
          type: "string",
          transform: [{ op: "regex_replace", pattern: "<(?!\\/?br\\b)[^>]+>", replace: "", flags: "gi" }],
        },
      },
    },
  });
  assert.equal(validation.valid, true);
});

test("http_json text template cleans dangling separators and falls back to default when all placeholders empty", async () => {
  const { extractJsonRecords, renderTextTemplate } = await import("../lib/extraction/http-json-engine.mjs");

  assert.equal(renderTextTemplate("{{CityList}}, {{PropinsiList}}", { CityList: "Purwakarta", PropinsiList: "Jawa Barat" }), "Purwakarta, Jawa Barat");
  assert.equal(renderTextTemplate("{{CityList}}, {{PropinsiList}}", { CityList: "", PropinsiList: "Jawa Barat" }), "Jawa Barat");
  assert.equal(renderTextTemplate("{{CityList}}, {{PropinsiList}}", { CityList: "Purwakarta", PropinsiList: "" }), "Purwakarta");
  assert.equal(renderTextTemplate("{{CityList}}, {{PropinsiList}}", { CityList: "", PropinsiList: "" }), "");

  const mock = {
    items: [
      { JobID: "1", JobTitle: "Backend Engineer", CityList: "", PropinsiList: "" },
      { JobID: "2", JobTitle: "QA Engineer", CityList: "", PropinsiList: "Jawa Barat" },
    ],
  };
  const extracted = extractJsonRecords(mock, {
    response_unwrap: { items_path: "items" },
    listing: {
      fields: {
        title: { selector: "JobTitle", strategy: "text", target: "title", required: true },
        url: { selector: "JobID", strategy: "regex", pattern: "https://example.com/jobs/{{JobID}}", type: "url", target: "url", required: true },
        location: { selector: "CityList, PropinsiList", strategy: "regex", pattern: "{{CityList}}, {{PropinsiList}}", default: "Indonesia", target: "location" },
      },
    },
  }, "https://example.com", "Acme");

  assert.equal(extracted.items[0].job.location, "Indonesia");
  assert.equal(extracted.items[1].job.location, "Jawa Barat");
});

test("next_click and load_more pagination strategies validate selector requirements", () => {
  for (const strategy of ["next_click", "load_more"]) {
    const missing = validateExtractionSchema({
      version: 1,
      mode: "schema",
      engine: "playwright",
      listing: {
        url: "https://example.com/jobs",
        item_selector: ".job-card",
        fields: {
          title: { selector: ".title", strategy: "text", target: "title", required: true },
          url: { selector: "a", strategy: "attribute", attribute: "href", target: "url", required: true },
        },
      },
      pagination: { strategy, selector: "", max_pages: 5 },
    });
    assert.equal(missing.valid, false);
    assert.ok(missing.errors.some((e) => e.includes(strategy)));

    const valid = validateExtractionSchema({
      version: 1,
      mode: "schema",
      engine: "playwright",
      listing: {
        url: "https://example.com/jobs",
        item_selector: ".job-card",
        fields: {
          title: { selector: ".title", strategy: "text", target: "title", required: true },
          url: { selector: "a", strategy: "attribute", attribute: "href", target: "url", required: true },
        },
      },
      pagination: { strategy, selector: "#btnNext", max_pages: 11 },
    });
    assert.equal(valid.valid, true);
  }
});
