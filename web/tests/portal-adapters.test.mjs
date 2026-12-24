import assert from "node:assert/strict";
import test from "node:test";
import {
  computeJobRelevanceScore,
  detectPortalAdapter,
  extractJsonLdJobs,
  parseAdapterResponse,
  parseGlintsPayload,
  parseJobStreetPayload,
  parseKalibrrPayload,
  parseLinkedInAlertText,
} from "../scripts/portal-adapters.mjs";
import { consumeEvalQueue } from "../scripts/portal-explorer-worker.mjs";

test("detectPortalAdapter maps Indonesian portals and LinkedIn safely", () => {
  assert.equal(detectPortalAdapter("jobstreet-id", "https://id.jobstreet.com/api"), "jobstreet");
  assert.equal(detectPortalAdapter("custom", "https://glints.com/api/graphql"), "glints");
  assert.equal(detectPortalAdapter("kalibrr", "https://www.kalibrr.com/api/job_board/search"), "kalibrr");
  assert.equal(detectPortalAdapter("linkedin-jobs", "https://www.linkedin.com/jobs/"), "linkedin_alert");
  assert.equal(detectPortalAdapter("astra-career", "https://career.astra.co.id/jobs"), "auto");
});

test("parseJobStreetPayload extracts standard fields and derives job URL", () => {
  const jobs = parseJobStreetPayload({
    data: [
      {
        id: "7890123",
        title: "Backend Engineer (Node.js)",
        advertiser: { description: "PT Maju Bersama" },
        locations: [{ label: "Jakarta Selatan" }],
        teaser: "Build scalable APIs with Node.js and MySQL.",
        listingDate: "2026-12-24",
      },
    ],
  }, "https://id.jobstreet.com");
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].title, "Backend Engineer (Node.js)");
  assert.equal(jobs[0].company, "PT Maju Bersama");
  assert.equal(jobs[0].location, "Jakarta Selatan");
  assert.equal(jobs[0].applyUrl, "https://id.jobstreet.com/job/7890123");
});

test("parseGlintsPayload and parseKalibrrPayload normalize fields", () => {
  const glints = parseGlintsPayload({
    data: {
      searchJobsV3: {
        jobsInPage: [
          {
            id: "abc-123",
            title: "Flutter Developer",
            company: { name: "Glints Demo" },
            location: { formattedName: "Surabaya" },
          },
        ],
      },
    },
  }, "https://glints.com");
  assert.equal(glints.length, 1);
  assert.equal(glints[0].applyUrl, "https://glints.com/id/opportunities/jobs/abc-123");

  const kalibrr = parseKalibrrPayload({
    jobs: [
      {
        id: 456,
        slug: "fullstack-engineer",
        name: "Fullstack Engineer",
        company_name: "Kalibrr Co",
        company: { code: "kalibrr-co" },
        google_location: { address_components: { city: "Bandung" } },
      },
    ],
  }, "https://www.kalibrr.com");
  assert.equal(kalibrr.length, 1);
  assert.equal(kalibrr[0].applyUrl, "https://www.kalibrr.com/c/kalibrr-co/jobs/456/fullstack-engineer");
});

test("extractJsonLdJobs resolves relative URLs and rejects javascript URLs", () => {
  const html = `
    <html><head>
      <script type="application/ld+json">
        {"@type":"JobPosting","title":"IT Staff","hiringOrganization":{"name":"Indofood"},"jobLocation":{"address":{"addressLocality":"Surabaya","addressCountry":"ID"}},"url":"/careers/it-staff","description":"Manage internal systems and ERP integrations carefully across facilities."}
      </script>
      <script type="application/ld+json">
        {"@type":"JobPosting","title":"Bad Job","url":"javascript:alert(1)"}
      </script>
    </head></html>
  `;
  const jobs = extractJsonLdJobs(html, "https://career.indofood.com", "Indofood");
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].applyUrl, "https://career.indofood.com/careers/it-staff");
  assert.equal(jobs[0].location, "Surabaya, ID");
});

test("parseLinkedInAlertText parses email links and RSS safely", () => {
  const html = `<a href="https://www.linkedin.com/comm/jobs/view/99887766?trackingId=xyz">Software Engineer</a>`;
  const fromHtml = parseLinkedInAlertText(html);
  assert.equal(fromHtml.length, 1);
  assert.equal(fromHtml[0].applyUrl, "https://www.linkedin.com/jobs/view/99887766");

  const rss = `<rss><channel><item><title>Data Analyst</title><link>https://www.linkedin.com/jobs/view/112233</link><description>SQL &amp; Python</description></item></channel></rss>`;
  const res = parseAdapterResponse({ adapter: "linkedin_alert", rawText: rss, contentType: "application/rss+xml" });
  assert.equal(res.adapterUsed, "linkedin_alert");
  assert.equal(res.jobs.length, 1);
  assert.equal(res.jobs[0].title, "Data Analyst");
});

test("computeJobRelevanceScore bounds scores between 0 and 100", () => {
  const high = computeJobRelevanceScore(
    {
      title: "Backend Node.js Engineer",
      location: "Surabaya, East Java",
      description: "Looking for an experienced Node.js and MySQL engineer to build reliable APIs and queue workers.",
      applyUrl: "https://example.com/job/1",
    },
    { titleKeywords: ["backend", "node"], locationKeywords: ["surabaya"] },
  );
  const low = computeJobRelevanceScore(
    { title: "Barista", location: "Bali", description: "Brew coffee", applyUrl: "" },
    { titleKeywords: ["backend", "node"], locationKeywords: ["surabaya"] },
  );
  assert.ok(high >= 85 && high <= 100, `expected high score, got ${high}`);
  assert.ok(low < high && low >= 0, `expected low < high, got ${low}`);
});

test("consumeEvalQueue scores job, dispatches webhook, and marks queue done", async () => {
  const updates = [];
  const webhooks = [];
  const mockPool = {
    async query(sql) {
      if (sql.includes("FROM co_job_queue")) {
        return [[{ id: "q-1", job_id: "eval:jobstreet:abc123", username: "aqshal", attempts: 0, max_attempts: 2 }]];
      }
      if (sql.includes("FROM co_portal_discovered_jobs")) {
        return [[{
          id: "d-1",
          owner_username: "aqshal",
          portal_key: "jobstreet",
          job_hash: "abc123hash",
          title: "Backend Engineer",
          company: "PT Contoh",
          location: "Surabaya",
          description_text: "Node.js MySQL API engineer position with strong growth opportunities.",
          apply_url: "https://id.jobstreet.com/job/123",
          title_keywords_json: JSON.stringify(["backend"]),
          location_keywords_json: JSON.stringify(["surabaya"]),
        }]];
      }
      if (sql.includes("FROM co_user_backoffice_config")) {
        return [[{ enabled: 1, base_url: "https://example.com", webhook_url: "https://example.com/wh" }]];
      }
      return [[]];
    },
    async execute(sql, params) {
      updates.push({ sql, params });
      return [{ affectedRows: 1 }];
    },
  };

  const result = await consumeEvalQueue(mockPool, {
    limit: 1,
    minScore: 50,
    webhookFn: async (_pool, _owner, _cfg, event, payload) => {
      webhooks.push({ event, payload });
      return { sent: true, status: 200 };
    },
  });

  assert.equal(result.processed, 1);
  assert.equal(webhooks.length, 1);
  assert.equal(webhooks[0].event, "job_discovered");
  assert.ok(webhooks[0].payload.gateScore >= 70);
  assert.ok(updates.some((u) => u.sql.includes("status = 'completed'")));
  assert.ok(updates.some((u) => u.sql.includes("co_traffic_logs")));
});

test("detectPortalAdapter and parsers cover Pintarnya, MakaryoHub, and global ATS boards", () => {
  assert.equal(detectPortalAdapter("pintarnya", "https://pintarnya.com/lowongan"), "pintarnya");
  assert.equal(detectPortalAdapter("makaryohub", "https://makaryohub.com/api/jobs"), "makaryohub");
  assert.equal(detectPortalAdapter("custom", "https://boards-api.greenhouse.io/v1/boards/acme/jobs"), "greenhouse");
  assert.equal(detectPortalAdapter("custom", "https://api.lever.co/v0/postings/acme"), "lever");
  assert.equal(detectPortalAdapter("custom", "https://api.ashbyhq.com/posting-api/job-board/acme"), "ashby");
  assert.equal(detectPortalAdapter("custom", "https://apply.workable.com/api/v3/accounts/acme/jobs"), "workable");
  assert.equal(detectPortalAdapter("custom", "https://api.smartrecruiters.com/v1/companies/acme/postings"), "smartrecruiters");

  const pin = parseAdapterResponse({
    adapter: "pintarnya",
    rawText: JSON.stringify({ data: [{ id: "p-1", title: "Staff IT", company_name: "PT Nusantara", city_name: "Surabaya" }] }),
    contentType: "application/json",
    baseUrl: "https://pintarnya.com",
  });
  assert.equal(pin.adapterUsed, "pintarnya");
  assert.equal(pin.jobs.length, 1);
  assert.equal(pin.jobs[0].applyUrl, "https://pintarnya.com/lowongan/p-1");

  const mk = parseAdapterResponse({
    adapter: "makaryohub",
    rawText: JSON.stringify({ data: [{ id: "mk-9", title: "Web Developer", instansi: "Makaryo Demo", regency: "Pasuruan" }] }),
    contentType: "application/json",
    baseUrl: "https://makaryohub.com",
  });
  assert.equal(mk.adapterUsed, "makaryohub");
  assert.equal(mk.jobs.length, 1);
  assert.equal(mk.jobs[0].applyUrl, "https://makaryohub.com/lowongan/mk-9");

  const gh = parseAdapterResponse({
    adapter: "greenhouse",
    rawText: JSON.stringify({ jobs: [{ id: 11, title: "Platform Engineer", location: { name: "Remote" }, absolute_url: "https://boards.greenhouse.io/acme/jobs/11" }] }),
    contentType: "application/json",
  });
  assert.equal(gh.jobs.length, 1);
  assert.equal(gh.jobs[0].location, "Remote");

  const lv = parseAdapterResponse({
    adapter: "lever",
    rawText: JSON.stringify([{ id: "lv-1", text: "Backend Dev", categories: { location: "Singapore" }, hostedUrl: "https://jobs.lever.co/acme/lv-1" }]),
    contentType: "application/json",
  });
  assert.equal(lv.jobs.length, 1);

  const ash = parseAdapterResponse({
    adapter: "ashby",
    rawText: JSON.stringify({ jobs: [{ id: "a-1", title: "Fullstack Engineer", location: "Global", jobUrl: "https://jobs.ashbyhq.com/acme/a-1" }] }),
    contentType: "application/json",
  });
  assert.equal(ash.jobs.length, 1);

  const wk = parseAdapterResponse({
    adapter: "workable",
    rawText: JSON.stringify({ results: [{ shortcode: "W1", title: "SRE", city: "London", country: "UK", url: "https://apply.workable.com/acme/j/W1/" }] }),
    contentType: "application/json",
  });
  assert.equal(wk.jobs.length, 1);

  const sr = parseAdapterResponse({
    adapter: "smartrecruiters",
    rawText: JSON.stringify({ content: [{ id: "sr-1", name: "QA Engineer", company: { identifier: "acme", name: "Acme" }, location: { city: "Jakarta", country: "ID" } }] }),
    contentType: "application/json",
  });
  assert.equal(sr.jobs.length, 1);
  assert.equal(sr.jobs[0].applyUrl, "https://jobs.smartrecruiters.com/acme/sr-1");
});

test("parseAdapterResponse falls back to HTML job links when JSON-LD is absent", () => {
  const html = `<html><body><a href="/lowongan/backend-engineer-surabaya">Backend Engineer Surabaya</a><a href="/about">About Us</a></body></html>`;
  const res = parseAdapterResponse({
    adapter: "pintarnya",
    rawText: html,
    contentType: "text/html",
    baseUrl: "https://pintarnya.com",
    fallbackCompany: "Pintarnya",
  });
  assert.equal(res.adapterUsed, "pintarnya_links");
  assert.equal(res.jobs.length, 1);
  assert.equal(res.jobs[0].applyUrl, "https://pintarnya.com/lowongan/backend-engineer-surabaya");
});

test("mysql-queue-worker unifies eval:* and portal explorer cycle", async () => {
  const fs = await import("node:fs");
  const txt = fs.readFileSync(new URL("../../scripts/mysql-queue-worker.mjs", import.meta.url), "utf8");
  assert.ok(txt.includes('startsWith("eval:")'), "eval:* dispatch missing");
  assert.ok(txt.includes("processEvalQueueItem"), "processEvalQueueItem missing");
  assert.ok(txt.includes("runPortalExplorerCycle"), "runPortalExplorerCycle missing");
});

test("extractHtmlJobLinks matches /loker/ and /tawaran/ while ignoring blog and auth links", () => {
  const html = `
    <a href="/blog/cara-cek-loker-asli-atau-palsu">Cara Cek Loker Asli atau Palsu</a>
    <a href="/buat-tawaran">Buat Tawaran</a>
    <a href="/loker/pasuruan">Lowongan Pasuruan</a>
    <a href="/tawaran/backend-engineer-surabaya">Backend Engineer Surabaya</a>
  `;
  const res = parseAdapterResponse({
    adapter: "makaryohub",
    rawText: html,
    contentType: "text/html",
    baseUrl: "https://makaryohub.com",
    fallbackCompany: "MakaryoHub",
  });
  assert.equal(res.jobs.length, 2);
  assert.equal(res.jobs[0].applyUrl, "https://makaryohub.com/loker/pasuruan");
  assert.equal(res.jobs[1].applyUrl, "https://makaryohub.com/tawaran/backend-engineer-surabaya");
});
