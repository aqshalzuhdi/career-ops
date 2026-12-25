/**
 * Phase 4 Bounded Preview Crawl (PRD-TDD-CS-002 v3.0).
 * Reuses runSchemaExtraction & validateExtractionUrl. Enforces strict preview caps,
 * produces raw/normalized/custom/validation records, and never writes to Pipeline or webhooks.
 */

import { runSchemaExtraction, validateExtractionUrl } from "./extraction-runner.mjs";

const STANDARD_KEYS = new Set([
  "title",
  "url",
  "company",
  "location",
  "locations",
  "description",
  "postedAt",
  "employmentType",
  "workplaceType",
  "country",
]);

export async function runPreviewCrawl({
  startUrl,
  extraction,
  defaultCompany = "",
  maxRecords = 10,
  maxPages = 2,
  fetchText,
  onError,
} = {}) {
  const startedAt = Date.now();
  const check = validateExtractionUrl(String(startUrl || extraction?.listing?.url || "").trim());
  if (!check.ok) {
    const err = new Error(check.error || "Invalid startUrl");
    err.code = "SOURCE_URL_INVALID";
    throw err;
  }

  const cappedPages = Math.max(1, Math.min(5, Number(maxPages || 2)));
  const cappedRecords = Math.max(1, Math.min(25, Number(maxRecords || 10)));

  const previewSchema = {
    ...(extraction || {}),
    pagination: {
      ...(extraction?.pagination || { strategy: "none" }),
      max_pages: Math.min(cappedPages, Number(extraction?.pagination?.max_pages || cappedPages)),
    },
    limits: {
      ...(extraction?.limits || {}),
      max_records: cappedRecords,
      max_detail_pages: Math.min(5, Number(extraction?.limits?.max_detail_pages || 5)),
      request_delay_ms: Math.min(1000, Number(extraction?.limits?.request_delay_ms || 300)),
    },
  };

  const entry = {
    id: `preview_${Date.now()}`,
    name: defaultCompany || "Preview Portal",
    careers_url: check.url,
    provider: "generic-web",
    extraction: previewSchema,
  };

  const errors = [];
  const jobs = await runSchemaExtraction(entry, {
    fetchText,
    onError: async (ev) => {
      errors.push(ev);
      if (typeof onError === "function") await onError(ev);
    },
  });

  const records = jobs.slice(0, cappedRecords).map((job) => {
    const normalized = {};
    const custom = {};
    for (const [k, v] of Object.entries(job || {})) {
      if (STANDARD_KEYS.has(k)) normalized[k] = v;
      else custom[k] = v;
    }
    const fieldErrors = [];
    if (!normalized.title) fieldErrors.push("Missing required field: title");
    if (!normalized.url) fieldErrors.push("Missing required field: url");
    return {
      raw: job,
      normalized,
      custom,
      validation: { valid: fieldErrors.length === 0, errors: fieldErrors },
    };
  });

  const validCount = records.filter((r) => r.validation.valid).length;
  return {
    success: true,
    mode: "preview_crawl",
    startUrl: check.url,
    durationMs: Date.now() - startedAt,
    stats: {
      pagesLimit: cappedPages,
      recordsFound: jobs.length,
      recordsSampled: records.length,
      recordsValid: validCount,
      recordsInvalid: records.length - validCount,
      errorsCount: errors.length,
    },
    records,
    errors,
  };
}
