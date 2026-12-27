import crypto from "node:crypto";

export const EXTRACTION_ENGINES = ["auto", "http", "playwright", "http_json"];
export const EXTRACTION_MODES = ["default", "schema"];
export const EXTRACTION_STRATEGIES = [
  "text",
  "attribute",
  "multiple_text",
  "multiple_attribute",
  "html_to_text",
  "regex",
];
export const FIELD_TYPES = ["string", "number", "boolean", "date", "url", "array", "object"];
export const CANONICAL_TARGETS = [
  "title",
  "url",
  "company",
  "location",
  "locations",
  "description",
  "postedAt",
  "employmentType",
  "workplaceType",
  "department",
  "team",
  "country",
  "custom",
];
export const PAGINATION_STRATEGIES = ["none", "next_link", "next_click", "load_more", "page_parameter", "page_path"];
export const ALLOWED_TRANSFORMS = [
  "trim",
  "normalize_whitespace",
  "lowercase",
  "uppercase",
  "strip_html",
  "decode_entities",
  "resolve_url",
  "parse_number",
  "parse_date",
  "regex_extract",
  "regex_replace",
  "map_value",
];

export const DEFAULT_LIMITS = {
  max_records: 100,
  max_detail_pages: 30,
  request_delay_ms: 1500,
  timeout_ms: 25000,
  concurrency: 1,
};

/**
 * Derive a deterministic, stable portal identifier for tracked_companies entries.
 * Legacy entries without an explicit `id` get the same ID across reorders.
 *
 * @param {Record<string, unknown>} entry
 * @returns {string}
 */
export function getStablePortalId(entry) {
  const existing = typeof entry?.id === "string" ? entry.id.trim() : "";
  if (existing && /^[a-zA-Z0-9_-]{3,80}$/.test(existing)) {
    return existing;
  }
  const name = String(entry?.name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const careersUrl = String(entry?.careers_url ?? entry?.api ?? "").trim().toLowerCase();
  const provider = String(entry?.provider ?? "auto").trim().toLowerCase();
  const hash = crypto
    .createHash("sha256")
    .update(`${name}|${careersUrl}|${provider}`)
    .digest("hex")
    .slice(0, 12);
  return `portal_${hash}`;
}

/**
 * Compute a stable short hash of an extraction schema for run telemetry.
 *
 * @param {unknown} extraction
 * @returns {string}
 */
export function hashExtractionSchema(extraction) {
  const stable = JSON.stringify(extraction ?? {});
  return crypto.createHash("sha256").update(stable).digest("hex").slice(0, 16);
}

/**
 * Build a sensible starter extraction schema for a portal URL.
 *
 * @param {string} [careersUrl]
 * @returns {Record<string, unknown>}
 */
export function defaultExtractionSchema(careersUrl = "") {
  return {
    version: 1,
    mode: "schema",
    engine: "auto",
    listing: {
      url: careersUrl,
      item_selector: "a[href*='/job'], a[href*='/loker/'], a[href*='/career']",
      sub_item_selector: "",
      fields: {
        title: {
          label: "Job Title",
          selector: "",
          strategy: "text",
          type: "string",
          target: "title",
          required: true,
          transform: ["trim", "normalize_whitespace"],
        },
        job_url: {
          label: "Job URL",
          selector: "",
          strategy: "attribute",
          attribute: "href",
          type: "url",
          target: "url",
          required: true,
          transform: ["resolve_url"],
        },
      },
    },
    detail: {
      enabled: false,
      max_pages: 30,
      fields: {},
    },
    pagination: {
      strategy: "none",
      selector: "",
      max_pages: 5,
    },
    limits: { ...DEFAULT_LIMITS },
  };
}

/**
 * Normalize an extraction config with safe defaults without mutating input.
 *
 * @param {Record<string, unknown>} extraction
 * @param {string} [fallbackUrl]
 * @returns {Record<string, unknown>}
 */
export function normalizePortalExtraction(extraction, fallbackUrl = "") {
  const src = extraction && typeof extraction === "object" ? extraction : {};
  const listing = src.listing && typeof src.listing === "object" ? src.listing : {};
  const detail = src.detail && typeof src.detail === "object" ? src.detail : {};
  const pagination = src.pagination && typeof src.pagination === "object" ? src.pagination : {};
  const limits = src.limits && typeof src.limits === "object" ? src.limits : {};
  const request = src.request && typeof src.request === "object" && !Array.isArray(src.request) ? src.request : {};
  const unwrap = src.response_unwrap && typeof src.response_unwrap === "object" && !Array.isArray(src.response_unwrap)
    ? src.response_unwrap
    : {};
  const hasRequest = Boolean(request.url || request.body_template || String(src.engine) === "http_json");
  const hasUnwrap = Boolean(unwrap.root_path || unwrap.split_delimiter || unwrap.items_path || (unwrap.segment_index !== undefined && unwrap.segment_index !== ""));

  return {
    version: Number.isFinite(Number(src.version)) && Number(src.version) >= 1 ? Math.floor(Number(src.version)) : 1,
    mode: src.mode === "schema" ? "schema" : "default",
    engine: EXTRACTION_ENGINES.includes(String(src.engine)) ? String(src.engine) : "auto",
    listing: {
      url: String(listing.url || fallbackUrl || "").trim(),
      item_selector: String(listing.item_selector || "").trim(),
      sub_item_selector: String(listing.sub_item_selector || "").trim(),
      fields: listing.fields && typeof listing.fields === "object" && !Array.isArray(listing.fields)
        ? listing.fields
        : {},
    },
    detail: {
      enabled: detail.enabled === true,
      max_pages: clampInt(detail.max_pages, 1, 100, 30),
      fields: detail.fields && typeof detail.fields === "object" && !Array.isArray(detail.fields)
        ? detail.fields
        : {},
    },
    pagination: {
      strategy: PAGINATION_STRATEGIES.includes(String(pagination.strategy)) ? String(pagination.strategy) : "none",
      selector: String(pagination.selector || "").trim(),
      param: String(pagination.param || "page").trim(),
      path_template: String(pagination.path_template || "").trim(),
      max_pages: clampInt(pagination.max_pages, 1, 100, 5),
    },
    limits: {
      max_records: clampInt(limits.max_records, 1, 500, DEFAULT_LIMITS.max_records),
      max_detail_pages: clampInt(limits.max_detail_pages, 0, 100, DEFAULT_LIMITS.max_detail_pages),
      request_delay_ms: clampInt(limits.request_delay_ms, 200, 30000, DEFAULT_LIMITS.request_delay_ms),
      timeout_ms: clampInt(limits.timeout_ms, 3000, 60000, DEFAULT_LIMITS.timeout_ms),
      concurrency: 1,
    },
    ...(hasRequest
      ? {
          request: {
            method: String(request.method || "POST").toUpperCase() === "GET" ? "GET" : "POST",
            url: String(request.url || listing.url || fallbackUrl || "").trim(),
            headers: request.headers && typeof request.headers === "object" && !Array.isArray(request.headers)
              ? request.headers
              : {},
            body_template: typeof request.body_template === "string" ? request.body_template : "",
            page_size: clampInt(request.page_size, 1, 200, 20),
          },
        }
      : {}),
    ...(hasUnwrap
      ? {
          response_unwrap: {
            root_path: String(unwrap.root_path || "").trim(),
            split_delimiter: typeof unwrap.split_delimiter === "string" ? unwrap.split_delimiter : "",
            ...(unwrap.segment_index !== undefined && unwrap.segment_index !== null && unwrap.segment_index !== ""
              ? { segment_index: clampInt(unwrap.segment_index, 0, 20, 0) }
              : {}),
            items_path: String(unwrap.items_path || "").trim(),
          },
        }
      : {}),
  };
}

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

/**
 * Derive human-readable extraction status for UI cards.
 *
 * @param {Record<string, unknown>} entry
 * @param {boolean} [isValid]
 * @returns {"Not Configured" | "Provider Default" | "Custom Schema" | "Configuration Invalid"}
 */
export function getPortalExtractionStatus(entry, isValid = true) {
  const ext = entry?.extraction;
  if (!ext || typeof ext !== "object") {
    return entry?.provider ? "Provider Default" : "Not Configured";
  }
  if (ext.mode === "schema") {
    return isValid ? "Custom Schema" : "Configuration Invalid";
  }
  return entry?.provider ? "Provider Default" : "Not Configured";
}
