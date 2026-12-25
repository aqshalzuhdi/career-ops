/**
 * Dynamic webhook payload mapper for Career-Ops scheduled scans.
 * Normalizes extracted job fields (URL array splitting, `_custom.category`,
 * description -> structured `sections`, field renames, static fields)
 * before payloads leave Career-Ops.
 */

import {
  DEFAULT_NORMALIZER_CONFIG,
  normalizeDescriptionToSections,
  normalizeNormalizerConfig,
} from "./description-normalizer.mjs";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const DEFAULT_PAYLOAD_MAPPER_CONFIG = {
  splitUrlArray: true,
  mapCustomCategory: true,
  fieldRenames: {},
  includeFields: [],
  staticFields: {},
};

export const DEFAULT_WEBHOOK_TRANSFORM_CONFIG = {
  normalizer: DEFAULT_NORMALIZER_CONFIG,
  mapper: DEFAULT_PAYLOAD_MAPPER_CONFIG,
};

function isSafeKey(key) {
  return (
    typeof key === "string" &&
    /^[a-zA-Z0-9_.-]{1,64}$/.test(key) &&
    !FORBIDDEN_KEYS.has(key)
  );
}

function cleanStringRecord(input, { maxEntries = 30, maxValueLen = 200 } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out = {};
  let count = 0;
  for (const [key, value] of Object.entries(input)) {
    if (!isSafeKey(key)) continue;
    if (value === null || value === undefined) continue;
    if (typeof value === "object") continue;
    out[key] = typeof value === "boolean" || typeof value === "number"
      ? value
      : String(value).trim().slice(0, maxValueLen);
    count += 1;
    if (count >= maxEntries) break;
  }
  return out;
}

function cleanRenameRecord(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out = {};
  let count = 0;
  for (const [fromKey, toKey] of Object.entries(input)) {
    if (!isSafeKey(fromKey) || !isSafeKey(toKey)) continue;
    out[fromKey] = String(toKey);
    count += 1;
    if (count >= 30) break;
  }
  return out;
}

export function normalizeMapperConfig(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const includeFields = Array.isArray(src.includeFields)
    ? [...new Set(src.includeFields.map((k) => String(k ?? "").trim()).filter(isSafeKey))].slice(0, 40)
    : [];
  return {
    splitUrlArray: src.splitUrlArray !== false,
    mapCustomCategory: src.mapCustomCategory !== false,
    fieldRenames: cleanRenameRecord(src.fieldRenames),
    includeFields,
    staticFields: cleanStringRecord(src.staticFields),
  };
}

export function normalizeWebhookTransformConfig(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    normalizer: normalizeNormalizerConfig(src.normalizer),
    mapper: normalizeMapperConfig(src.mapper),
  };
}

function extractUrlParts(urlValue) {
  const list = Array.isArray(urlValue)
    ? urlValue
    : typeof urlValue === "string" && urlValue.trim()
      ? [urlValue.trim()]
      : [];

  let email = "";
  let applyUrl = "";
  const allUrls = [];

  for (const entry of list) {
    const str = String(entry ?? "").trim();
    if (!str) continue;
    allUrls.push(str);
    if (!email && /^mailto:/i.test(str)) {
      email = str.replace(/^mailto:/i, "").split("?")[0].trim();
    } else if (!applyUrl && /^https?:\/\//i.test(str)) {
      applyUrl = str;
    }
  }

  return { email, applyUrl, allUrls };
}

/**
 * Transform a single matched job object according to webhook transform rules.
 *
 * @param {Record<string, unknown>} job
 * @param {unknown} [rawTransformConfig]
 * @returns {Record<string, unknown>}
 */
export function mapWebhookJobPayload(job, rawTransformConfig) {
  if (!job || typeof job !== "object" || Array.isArray(job)) return {};
  const config = normalizeWebhookTransformConfig(rawTransformConfig);
  const { normalizer, mapper } = config;

  const out = {};
  for (const [k, v] of Object.entries(job)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    out[k] = v;
  }

  if (mapper.splitUrlArray && out.url !== undefined) {
    const { email, applyUrl, allUrls } = extractUrlParts(out.url);
    if (email && !out.email) out.email = email;
    if (applyUrl && !out.applyUrl) out.applyUrl = applyUrl;
    if (Array.isArray(out.url) && allUrls.length > 0 && !out.urls) {
      out.urls = allUrls;
    }
  }

  if (mapper.mapCustomCategory && out._custom && typeof out._custom === "object" && !Array.isArray(out._custom)) {
    const customCat = String(out._custom.category ?? "").trim();
    if (customCat && !out.category) {
      out.category = customCat;
    }
  }

  if (normalizer.mode !== "off" && typeof out.description === "string" && out.description.trim()) {
    const sections = normalizeDescriptionToSections(out.description, normalizer);
    if (sections.length > 0) {
      out.sections = sections;
    }
  }

  for (const [fromKey, toKey] of Object.entries(mapper.fieldRenames)) {
    if (Object.prototype.hasOwnProperty.call(out, fromKey)) {
      out[toKey] = out[fromKey];
      if (toKey !== fromKey) delete out[fromKey];
    }
  }

  let finalObj = out;
  if (mapper.includeFields.length > 0) {
    finalObj = {};
    for (const key of mapper.includeFields) {
      if (Object.prototype.hasOwnProperty.call(out, key)) {
        finalObj[key] = out[key];
      }
    }
  }

  for (const [staticKey, staticVal] of Object.entries(mapper.staticFields)) {
    finalObj[staticKey] = staticVal;
  }

  return finalObj;
}

/**
 * Transform a list of matched jobs before webhook dispatch.
 *
 * @param {Array<Record<string, unknown>>} jobs
 * @param {unknown} [rawTransformConfig]
 * @returns {Array<Record<string, unknown>>}
 */
export function mapWebhookJobs(jobs, rawTransformConfig) {
  if (!Array.isArray(jobs)) return [];
  return jobs.map((job) => mapWebhookJobPayload(job, rawTransformConfig));
}
