function getByPath(obj, pathStr) {
  if (!pathStr) return obj;
  const parts = String(pathStr).split(".").map((p) => p.trim()).filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = cur[part];
  }
  return cur;
}

function resolveSafeUrl(raw, baseUrl) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return "";
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (resolved.protocol !== "https:" && resolved.protocol !== "http:") return "";
    return resolved.href;
  } catch {
    return "";
  }
}

function stripHtmlTags(input) {
  return String(input ?? "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectPortalAdapter(portalKey, exploreUrl) {
  const key = String(portalKey ?? "").trim().toLowerCase();
  const url = String(exploreUrl ?? "").trim().toLowerCase();
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    host = "";
  }

  if (key.includes("linkedin") || host.includes("linkedin.com")) {
    return "linkedin_alert";
  }
  if (key.includes("jobstreet") || key.includes("seek") || host.includes("jobstreet.") || host.includes("seek.com")) {
    return "jobstreet";
  }
  if (key.includes("glints") || host.includes("glints.com")) {
    return "glints";
  }
  if (key.includes("kalibrr") || host.includes("kalibrr.com")) {
    return "kalibrr";
  }
  if (key.includes("pintarnya") || host.includes("pintarnya.com")) {
    return "pintarnya";
  }
  if (key.includes("makaryohub") || key.includes("makaryo") || host.includes("makaryohub.com")) {
    return "makaryohub";
  }
  if (key.includes("greenhouse") || host.includes("greenhouse.io")) {
    return "greenhouse";
  }
  if (key.includes("lever") || host.includes("lever.co")) {
    return "lever";
  }
  if (key.includes("ashby") || host.includes("ashbyhq.com")) {
    return "ashby";
  }
  if (key.includes("workable") || host.includes("workable.com")) {
    return "workable";
  }
  if (key.includes("smartrecruiters") || host.includes("smartrecruiters.com")) {
    return "smartrecruiters";
  }
  return "auto";
}

function normalizeJobRecord(raw, baseUrl, fallbackCompany) {
  return {
    title: String(raw.title ?? "").trim().slice(0, 200),
    company: String(raw.company ?? fallbackCompany ?? "").trim().slice(0, 160),
    location: String(raw.location ?? "").trim().slice(0, 160),
    applyUrl: resolveSafeUrl(raw.applyUrl, baseUrl),
    description: stripHtmlTags(raw.description ?? "").slice(0, 4000),
    postedAt: raw.postedAt ? String(raw.postedAt).slice(0, 64) : null,
    externalId: raw.externalId !== undefined && raw.externalId !== null ? String(raw.externalId).slice(0, 128) : null,
  };
}

export function parseJobStreetPayload(payload, baseUrl, fallbackCompany = "") {
  const items = Array.isArray(payload?.data)
    ? payload.data
    : Array.isArray(payload?.jobs)
      ? payload.jobs
      : Array.isArray(payload)
        ? payload
        : [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const id = item.id ?? item.jobId ?? null;
      const loc = Array.isArray(item.locations)
        ? item.locations.map((l) => (typeof l === "string" ? l : l?.label || l?.name || "")).filter(Boolean).join(", ")
        : String(item.location ?? item.jobLocation ?? item.area ?? "");
      const urlRaw = item.jobUrl || item.url || item.link || (id ? `https://id.jobstreet.com/job/${encodeURIComponent(String(id))}` : "");
      return normalizeJobRecord({
        title: item.title ?? item.jobTitle ?? item.role,
        company: item.companyName ?? item.advertiser?.description ?? item.company?.name ?? item.company ?? fallbackCompany,
        location: loc,
        applyUrl: urlRaw,
        description: item.teaser ?? item.description ?? item.bulletPoints?.join("; ") ?? "",
        postedAt: item.listingDate ?? item.postedAt ?? null,
        externalId: id,
      }, baseUrl, fallbackCompany);
    })
    .filter((j) => j.title && j.applyUrl);
}

export function parseGlintsPayload(payload, baseUrl, fallbackCompany = "") {
  const items = Array.isArray(payload?.data?.searchJobsV3?.jobsInPage)
    ? payload.data.searchJobsV3.jobsInPage
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.jobs)
        ? payload.jobs
        : Array.isArray(payload)
          ? payload
          : [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const id = item.id ?? item.uuid ?? null;
      const loc = item.location?.formattedName
        || item.location?.name
        || item.city?.name
        || (typeof item.location === "string" ? item.location : "");
      const urlRaw = item.url
        || item.applyUrl
        || (id ? `https://glints.com/id/opportunities/jobs/${encodeURIComponent(String(id))}` : "");
      return normalizeJobRecord({
        title: item.title ?? item.jobTitle,
        company: item.company?.name ?? item.companyName ?? fallbackCompany,
        location: loc,
        applyUrl: urlRaw,
        description: item.description ?? item.summary ?? "",
        postedAt: item.createdAt ?? item.postedAt ?? null,
        externalId: id,
      }, baseUrl, fallbackCompany);
    })
    .filter((j) => j.title && j.applyUrl);
}

export function parseKalibrrPayload(payload, baseUrl, fallbackCompany = "") {
  const items = Array.isArray(payload?.jobs)
    ? payload.jobs
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload)
        ? payload
        : [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const id = item.id ?? item.code ?? null;
      const companyName = item.company_name ?? item.company?.name ?? fallbackCompany;
      const city = item.google_location?.address_components?.city
        || item.city
        || item.location
        || "";
      const slug = item.slug ? String(item.slug) : "";
      const companyCode = item.company?.code ? String(item.company.code) : "";
      const urlRaw = item.url
        || item.apply_url
        || (companyCode && id ? `https://www.kalibrr.com/c/${encodeURIComponent(companyCode)}/jobs/${encodeURIComponent(String(id))}/${encodeURIComponent(slug)}` : "");
      return normalizeJobRecord({
        title: item.name ?? item.title,
        company: companyName,
        location: city,
        applyUrl: urlRaw,
        description: item.description ?? item.qualifications ?? "",
        postedAt: item.activation_date ?? item.created_at ?? null,
        externalId: id,
      }, baseUrl, fallbackCompany);
    })
    .filter((j) => j.title && j.applyUrl);
}

export function parsePintarnyaPayload(payload, baseUrl = "https://pintarnya.com", fallbackCompany = "") {
  const items = Array.isArray(payload?.data?.jobs)
    ? payload.data.jobs
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.jobs)
        ? payload.jobs
        : Array.isArray(payload?.results)
          ? payload.results
          : Array.isArray(payload)
            ? payload
            : [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const id = item.id ?? item.job_id ?? item.slug ?? null;
      const loc = item.city_name
        || item.location_name
        || item.location?.city
        || item.location?.name
        || (typeof item.location === "string" ? item.location : "");
      const urlRaw = item.url
        || item.apply_url
        || item.share_url
        || (id ? `https://pintarnya.com/lowongan/${encodeURIComponent(String(id))}` : "");
      return normalizeJobRecord({
        title: item.title ?? item.job_title ?? item.name ?? item.position,
        company: item.company_name ?? item.company?.name ?? item.employer_name ?? fallbackCompany,
        location: loc,
        applyUrl: urlRaw,
        description: item.description ?? item.requirements ?? item.summary ?? "",
        postedAt: item.published_at ?? item.created_at ?? item.postedAt ?? null,
        externalId: id,
      }, baseUrl, fallbackCompany);
    })
    .filter((j) => j.title && j.applyUrl);
}

export function parseMakaryoHubPayload(payload, baseUrl = "https://makaryohub.com", fallbackCompany = "") {
  const items = Array.isArray(payload?.data?.items)
    ? payload.data.items
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.jobs)
        ? payload.jobs
        : Array.isArray(payload?.vacancies)
          ? payload.vacancies
          : Array.isArray(payload)
            ? payload
            : [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const id = item.id ?? item.slug ?? item.code ?? null;
      const loc = item.location_name
        || item.city
        || item.regency
        || item.province
        || (typeof item.location === "string" ? item.location : "");
      const urlRaw = item.url
        || item.apply_url
        || item.link
        || (id ? `https://makaryohub.com/lowongan/${encodeURIComponent(String(id))}` : "");
      return normalizeJobRecord({
        title: item.title ?? item.name ?? item.position ?? item.job_title,
        company: item.company_name ?? item.company?.name ?? item.instansi ?? fallbackCompany,
        location: loc,
        applyUrl: urlRaw,
        description: item.description ?? item.kualifikasi ?? item.summary ?? "",
        postedAt: item.published_at ?? item.created_at ?? item.postedAt ?? null,
        externalId: id,
      }, baseUrl, fallbackCompany);
    })
    .filter((j) => j.title && j.applyUrl);
}

export function parseGreenhousePayload(payload, baseUrl, fallbackCompany = "") {
  const items = Array.isArray(payload?.jobs) ? payload.jobs : Array.isArray(payload) ? payload : [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => normalizeJobRecord({
      title: item.title,
      company: item.company?.name ?? fallbackCompany,
      location: item.location?.name ?? "",
      applyUrl: item.absolute_url ?? item.url,
      description: item.content ?? "",
      postedAt: item.updated_at ?? item.first_published ?? null,
      externalId: item.id,
    }, baseUrl, fallbackCompany))
    .filter((j) => j.title && j.applyUrl);
}

export function parseLeverPayload(payload, baseUrl, fallbackCompany = "") {
  const items = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => normalizeJobRecord({
      title: item.text ?? item.title,
      company: fallbackCompany,
      location: item.categories?.location ?? "",
      applyUrl: item.hostedUrl ?? item.applyUrl ?? item.url,
      description: item.descriptionPlain ?? item.description ?? "",
      postedAt: item.createdAt ? new Date(item.createdAt).toISOString() : null,
      externalId: item.id,
    }, baseUrl, fallbackCompany))
    .filter((j) => j.title && j.applyUrl);
}

export function parseAshbyPayload(payload, baseUrl, fallbackCompany = "") {
  const items = Array.isArray(payload?.jobs)
    ? payload.jobs
    : Array.isArray(payload?.jobPostings)
      ? payload.jobPostings
      : Array.isArray(payload)
        ? payload
        : [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => normalizeJobRecord({
      title: item.title,
      company: fallbackCompany,
      location: item.location ?? item.locationName ?? "",
      applyUrl: item.jobUrl ?? item.applyUrl ?? item.url,
      description: item.descriptionPlain ?? item.descriptionHtml ?? "",
      postedAt: item.publishedAt ?? item.publishedDate ?? null,
      externalId: item.id,
    }, baseUrl, fallbackCompany))
    .filter((j) => j.title && j.applyUrl);
}

export function parseWorkablePayload(payload, baseUrl, fallbackCompany = "") {
  const items = Array.isArray(payload?.results)
    ? payload.results
    : Array.isArray(payload?.jobs)
      ? payload.jobs
      : Array.isArray(payload)
        ? payload
        : [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => normalizeJobRecord({
      title: item.title,
      company: item.company ?? fallbackCompany,
      location: [item.city, item.state, item.country].filter(Boolean).join(", ") || item.location?.city || "",
      applyUrl: item.url ?? item.application_url ?? item.shortlink,
      description: item.description ?? "",
      postedAt: item.published ?? item.created_at ?? null,
      externalId: item.shortcode ?? item.id,
    }, baseUrl, fallbackCompany))
    .filter((j) => j.title && j.applyUrl);
}

export function parseSmartRecruitersPayload(payload, baseUrl, fallbackCompany = "") {
  const items = Array.isArray(payload?.content)
    ? payload.content
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload)
        ? payload
        : [];
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const loc = item.location
        ? [item.location.city, item.location.region, item.location.country].filter(Boolean).join(", ")
        : "";
      const companyId = item.company?.identifier ?? "";
      const urlRaw = item.ref
        || (companyId && item.id ? `https://jobs.smartrecruiters.com/${encodeURIComponent(companyId)}/${encodeURIComponent(String(item.id))}` : "");
      return normalizeJobRecord({
        title: item.name ?? item.title,
        company: item.company?.name ?? fallbackCompany,
        location: loc,
        applyUrl: urlRaw,
        description: item.jobAd?.sections?.jobDescription?.text ?? "",
        postedAt: item.releasedDate ?? null,
        externalId: item.id ?? item.uuid,
      }, baseUrl, fallbackCompany);
    })
    .filter((j) => j.title && j.applyUrl);
}

export function parseGenericJsonPayload(payload, fieldMapping = {}, baseUrl = "", fallbackCompany = "") {
  const source = fieldMapping.itemsPath ? getByPath(payload, fieldMapping.itemsPath) : payload;
  const list = Array.isArray(source)
    ? source
    : Array.isArray(source?.data)
      ? source.data
      : Array.isArray(source?.jobs)
        ? source.jobs
        : Array.isArray(source?.results)
          ? source.results
          : [];
  return list
    .filter((item) => item && typeof item === "object")
    .map((item) => normalizeJobRecord({
      title: getByPath(item, fieldMapping.title || "title") ?? item.position ?? item.jobTitle ?? item.name,
      company: getByPath(item, fieldMapping.company || "company") ?? item.companyName ?? fallbackCompany,
      location: getByPath(item, fieldMapping.location || "location") ?? item.city ?? "",
      applyUrl: getByPath(item, fieldMapping.applyUrl || "applyUrl") ?? item.url ?? item.link ?? "",
      description: getByPath(item, fieldMapping.description || "description") ?? item.summary ?? "",
      postedAt: getByPath(item, fieldMapping.postedAt || "postedAt") ?? null,
      externalId: getByPath(item, fieldMapping.externalId || "id") ?? null,
    }, baseUrl, fallbackCompany))
    .filter((j) => j.title && j.applyUrl);
}

function collectJsonLdJobPostings(node, out) {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdJobPostings(item, out);
    return;
  }
  if (typeof node !== "object") return;
  const type = String(node["@type"] ?? "").toLowerCase();
  if (type === "jobposting") {
    out.push(node);
    return;
  }
  if (Array.isArray(node["@graph"])) {
    collectJsonLdJobPostings(node["@graph"], out);
  }
}

export function extractJsonLdJobs(html, baseUrl = "", fallbackCompany = "") {
  const jobs = [];
  const regex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = regex.exec(String(html ?? ""))) !== null) {
    const raw = match[1].trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      collectJsonLdJobPostings(parsed, jobs);
    } catch {
      continue;
    }
  }
  return jobs
    .map((node) => {
      const locNode = Array.isArray(node.jobLocation) ? node.jobLocation[0] : node.jobLocation;
      const address = locNode?.address || {};
      const location = [address.addressLocality, address.addressRegion, address.addressCountry]
        .filter(Boolean)
        .join(", ");
      const company = node.hiringOrganization?.name ?? fallbackCompany;
      const externalId = node.identifier?.value ?? node.identifier ?? null;
      return normalizeJobRecord({
        title: node.title ?? node.name,
        company,
        location,
        applyUrl: node.url ?? node.sameAs ?? baseUrl,
        description: node.description ?? "",
        postedAt: node.datePosted ?? null,
        externalId,
      }, baseUrl, fallbackCompany);
    })
    .filter((j) => j.title && j.applyUrl);
}

export function extractHtmlJobLinks(html, baseUrl = "", fallbackCompany = "") {
  const out = [];
  const seen = new Set();
  const anchorRegex = /<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const pathPattern = /(\/(job|jobs|lowongan|lowongan-kerja|loker|tawaran|penawaran|vacancy|vacancies|jobdetail|karir|karir-detail|career|careers|career-detail|opportunity|opportunities)\/[^/?#]+|vacancy[^?#]*\.(aspx|html|php)\?[^#]*id=|lowongan[^?#]*\?[^#]*id=)/i;
  const ignorePattern = /(\/|^)(blog|artikel|buat-tawaran|login|signin|sign-in|register|daftar|tentang|about|kontak|contact|privacy|kebijakan|terms|syarat|bantuan|help)(\/|$)/i;
  let match;
  while ((match = anchorRegex.exec(String(html ?? ""))) !== null) {
    const rawHref = match[1].trim();
    const title = stripHtmlTags(match[2]).slice(0, 160);
    if (!title || title.length < 4 || title.length > 140) continue;
    if (ignorePattern.test(rawHref) || !pathPattern.test(rawHref)) continue;
    const applyUrl = resolveSafeUrl(rawHref, baseUrl);
    if (!applyUrl || seen.has(applyUrl)) continue;
    seen.add(applyUrl);
    out.push(normalizeJobRecord({
      title,
      company: fallbackCompany,
      location: "",
      applyUrl,
      description: "",
    }, baseUrl, fallbackCompany));
    if (out.length >= 40) break;
  }
  return out;
}

export function parseLinkedInAlertText(rawText, baseUrl = "https://www.linkedin.com", fallbackCompany = "") {
  const text = String(rawText ?? "");
  const out = [];
  const seen = new Set();

  const linkRegex = /href=["'](https?:\/\/(?:[a-z]+\.)?linkedin\.com\/(?:comm\/)?jobs\/view\/([^"'?\s/]+)[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = linkRegex.exec(text)) !== null) {
    const jobId = match[2];
    const cleanUrl = `https://www.linkedin.com/jobs/view/${encodeURIComponent(jobId)}`;
    const title = stripHtmlTags(match[3]).slice(0, 180);
    if (!title || seen.has(cleanUrl)) continue;
    seen.add(cleanUrl);
    out.push(normalizeJobRecord({
      title,
      company: fallbackCompany,
      location: "",
      applyUrl: cleanUrl,
      description: "",
      externalId: jobId,
    }, baseUrl, fallbackCompany));
  }

  if (out.length === 0) {
    const rssRegex = /<item>([\s\S]*?)<\/item>/gi;
    while ((match = rssRegex.exec(text)) !== null) {
      const block = match[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
      const descMatch = block.match(/<description>([\s\S]*?)<\/description>/i);
      const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
      const url = resolveSafeUrl(stripHtmlTags(linkMatch?.[1] ?? ""), baseUrl);
      const title = stripHtmlTags(titleMatch?.[1] ?? "");
      if (!title || !url || seen.has(url)) continue;
      seen.add(url);
      out.push(normalizeJobRecord({
        title,
        company: fallbackCompany,
        location: "",
        applyUrl: url,
        description: stripHtmlTags(descMatch?.[1] ?? ""),
        postedAt: dateMatch?.[1]?.trim() ?? null,
      }, baseUrl, fallbackCompany));
    }
  }

  return out;
}

export function parseAdapterResponse({ adapter, rawText, contentType = "", baseUrl = "", fieldMapping = {}, fallbackCompany = "" }) {
  const text = String(rawText ?? "").trim();
  if (!text) return { adapterUsed: adapter, jobs: [] };

  const looksJson = contentType.toLowerCase().includes("json") || text.startsWith("{") || text.startsWith("[");
  if (looksJson) {
    const parsed = JSON.parse(text);
    const jsonParsers = {
      jobstreet: parseJobStreetPayload,
      glints: parseGlintsPayload,
      kalibrr: parseKalibrrPayload,
      pintarnya: parsePintarnyaPayload,
      makaryohub: parseMakaryoHubPayload,
      greenhouse: parseGreenhousePayload,
      lever: parseLeverPayload,
      ashby: parseAshbyPayload,
      workable: parseWorkablePayload,
      smartrecruiters: parseSmartRecruitersPayload,
    };
    const fn = jsonParsers[adapter];
    if (fn) {
      return { adapterUsed: adapter, jobs: fn(parsed, baseUrl, fallbackCompany) };
    }
    return { adapterUsed: "generic_json", jobs: parseGenericJsonPayload(parsed, fieldMapping, baseUrl, fallbackCompany) };
  }

  if (adapter === "linkedin_alert") {
    return { adapterUsed: "linkedin_alert", jobs: parseLinkedInAlertText(text, baseUrl, fallbackCompany) };
  }

  const ldJobs = extractJsonLdJobs(text, baseUrl, fallbackCompany);
  if (ldJobs.length > 0) {
    return { adapterUsed: `${adapter === "auto" ? "generic_html" : adapter}_jsonld`, jobs: ldJobs };
  }
  const linkJobs = extractHtmlJobLinks(text, baseUrl, fallbackCompany);
  return { adapterUsed: `${adapter === "auto" ? "generic_html" : adapter}_links`, jobs: linkJobs };
}

export function computeJobRelevanceScore(job, { titleKeywords = [], locationKeywords = [] } = {}) {
  const title = String(job?.title ?? "").toLowerCase();
  const location = String(job?.location ?? "").toLowerCase();
  const desc = String(job?.description ?? "").toLowerCase();

  let score = 40;
  const cleanTitleKw = titleKeywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean);
  const cleanLocKw = locationKeywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean);

  if (cleanTitleKw.length === 0) {
    score += 20;
  } else {
    const matchedTitle = cleanTitleKw.filter((k) => title.includes(k)).length;
    const matchedDesc = cleanTitleKw.filter((k) => desc.includes(k)).length;
    if (matchedTitle > 0) score += Math.min(35, 20 + matchedTitle * 8);
    else if (matchedDesc > 0) score += Math.min(15, matchedDesc * 5);
  }

  if (cleanLocKw.length === 0) {
    score += 10;
  } else if (cleanLocKw.some((k) => location.includes(k))) {
    score += 15;
  }

  if (job?.applyUrl) score += 5;
  if (desc.length >= 80) score += 5;

  const clamped = Math.max(0, Math.min(100, score));
  return Math.round((clamped / 20) * 10) / 10;
}

export const DEFAULT_MIN_SCORE_FIVE = 3.5;

/**
 * Normalize legacy thresholds/scores to the canonical career-ops 0-5 scale.
 */
export function normalizeScoreToFive(raw, fallback = DEFAULT_MIN_SCORE_FIVE) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  const scaled = n > 10 ? n / 20 : n > 5 ? n / 2 : n;
  return Math.max(0, Math.min(5, Math.round(scaled * 10) / 10));
}

export async function renderPageWithPlaywright(targetUrl, options = {}) {
  const timeoutMs = Math.max(5_000, Math.min(30_000, Number(options.timeoutMs || 15_000)));
  const userAgent = String(options.userAgent || "career-ops-playwright/0.134.0");
  let chromium = null;
  try {
    const pwCoreMod = ["playwright", "core"].join("-");
    const pwFullMod = ["play", "wright"].join("");
    const pw = await import(/* webpackIgnore: true */ pwCoreMod).catch(() => import(/* webpackIgnore: true */ pwFullMod));
    chromium = pw?.chromium || pw?.default?.chromium || null;
  } catch {
    chromium = null;
  }
  if (!chromium) {
    return { ok: false, reason: "playwright_unavailable", html: "", finalUrl: targetUrl, status: null };
  }

  let browser = null;
  try {
    browser = await chromium.launch({ headless: true });
    const ctxOpts = { userAgent };
    if (options.storageState && typeof options.storageState === "object") {
      ctxOpts.storageState = options.storageState;
    }
    const context = await browser.newContext(ctxOpts);
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);
    const response = await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForLoadState("networkidle", { timeout: Math.min(5_000, timeoutMs) }).catch(() => {});
    const status = response ? response.status() : null;
    const finalUrl = page.url() || targetUrl;
    const html = await page.content();
    return { ok: true, reason: null, html, finalUrl, status };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : String(err),
      html: "",
      finalUrl: targetUrl,
      status: null,
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}
