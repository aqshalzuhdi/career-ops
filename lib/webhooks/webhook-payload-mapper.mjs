/**
 * Dynamic webhook payload mapper for Career-Ops scheduled scans and reusable
 * Webhook Profiles. Supports:
 * - URL array splitting (`mailto:` -> `email`, `https://` -> `applyUrl`)
 * - `_custom.category` -> `category`
 * - Description normalization into structured `sections` + `items`
 * - Nested dot-path mappings (`nestedMappings`, e.g. `_custom.logo` -> `company_logo`)
 * - Type coercion rules (`fieldTypes`: string, number, boolean, iso_date, first_string, array)
 * - Customizable `sectionSchema` keys for `sections` / `items`
 * - Top-level `fieldRenames`, `includeFields`, and `staticFields`
 */

import {
  DEFAULT_NORMALIZER_CONFIG,
  normalizeDescriptionToSections,
  normalizeNormalizerConfig,
} from "./description-normalizer.mjs";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const ALLOWED_FIELD_TYPES = new Set([
  "string",
  "number",
  "boolean",
  "iso_date",
  "first_string",
  "array",
]);

const ID_MONTHS = {
  jan: 0, januari: 0, january: 0,
  feb: 1, februari: 1, february: 1,
  mar: 2, maret: 2, march: 2,
  apr: 3, april: 3,
  mei: 4, may: 4,
  jun: 5, juni: 5, june: 5,
  jul: 6, juli: 6, july: 6,
  agt: 7, agu: 7, agustus: 7, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  okt: 9, oktober: 9, oct: 9, october: 9,
  nov: 10, november: 10,
  des: 11, desember: 11, dec: 11, december: 11,
};

export const DEFAULT_SECTION_SCHEMA = {
  sectionsKey: "sections",
  sectionTypeKey: "section_type",
  titleKey: "title",
  visibilityKey: "visibility",
  displayOrderKey: "display_order",
  itemsKey: "items",
  itemTypeKey: "item_type",
  contentKey: "content",
  itemOrderKey: "display_order",
};

export const DEFAULT_PAYLOAD_MAPPER_CONFIG = {
  splitUrlArray: true,
  mapCustomCategory: true,
  flattenCustom: false,
  urlExtractRules: [],
  nestedMappings: {},
  removeNestedSource: false,
  fieldTypes: {},
  sectionSchema: { ...DEFAULT_SECTION_SCHEMA },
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

function isSafePath(dotPath) {
  if (typeof dotPath !== "string" || dotPath.length === 0 || dotPath.length > 128) return false;
  const parts = dotPath.split(".");
  if (parts.length > 6) return false;
  return parts.every((seg) => /^[a-zA-Z0-9_-]{1,64}$/.test(seg) && !FORBIDDEN_KEYS.has(seg));
}

function getByPath(obj, dotPath) {
  if (!obj || typeof obj !== "object" || !isSafePath(dotPath)) return undefined;
  const parts = dotPath.split(".");
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    if (!Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
    cur = cur[part];
  }
  return cur;
}

function setByPath(obj, dotPath, value) {
  if (!obj || typeof obj !== "object" || !isSafePath(dotPath)) return;
  const parts = dotPath.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const seg = parts[i];
    if (!cur[seg] || typeof cur[seg] !== "object" || Array.isArray(cur[seg])) {
      cur[seg] = {};
    }
    cur = cur[seg];
  }
  cur[parts[parts.length - 1]] = value;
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

function cleanNestedMappings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out = {};
  let count = 0;
  for (const [fromPath, toPath] of Object.entries(input)) {
    if (!isSafePath(fromPath) || !isSafePath(toPath)) continue;
    out[fromPath] = String(toPath);
    count += 1;
    if (count >= 30) break;
  }
  return out;
}

function cleanFieldTypes(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out = {};
  let count = 0;
  for (const [fieldPath, typeName] of Object.entries(input)) {
    const cleanType = String(typeName ?? "").trim().toLowerCase();
    if (!isSafePath(fieldPath) || !ALLOWED_FIELD_TYPES.has(cleanType)) continue;
    out[fieldPath] = cleanType;
    count += 1;
    if (count >= 30) break;
  }
  return out;
}

function cleanSectionSchema(input) {
  const src = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const out = { ...DEFAULT_SECTION_SCHEMA };
  for (const key of Object.keys(DEFAULT_SECTION_SCHEMA)) {
    const candidate = String(src[key] ?? "").trim();
    if (candidate && isSafeKey(candidate)) {
      out[key] = candidate;
    }
  }
  return out;
}

function parseToIsoDate(value) {
  if (value === null || value === undefined) return "";
  const str = String(value).trim();
  if (!str) return "";

  // Match Indonesian/English day-month-year e.g. "16 Des 2026" or "22 December 2026"
  const dmY = str.match(/^(\d{1,2})\s+([a-zA-Z]+)\s+(\d{4})$/);
  if (dmY) {
    const day = Number(dmY[1]);
    const month = ID_MONTHS[dmY[2].toLowerCase()];
    const year = Number(dmY[3]);
    if (month !== undefined && day >= 1 && day <= 31 && year >= 1970 && year <= 2100) {
      const mm = String(month + 1).padStart(2, "0");
      const dd = String(day).padStart(2, "0");
      return `${year}-${mm}-${dd}`;
    }
  }

  const parsed = Date.parse(str);
  if (Number.isFinite(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return str;
}

function coerceValue(value, targetType) {
  switch (targetType) {
    case "string":
      if (value === null || value === undefined) return "";
      return Array.isArray(value) ? value.map(String).join(", ") : String(value).trim();
    case "first_string":
      if (Array.isArray(value)) return value.length > 0 ? String(value[0] ?? "").trim() : "";
      return value === null || value === undefined ? "" : String(value).trim();
    case "number": {
      if (typeof value === "number") return Number.isFinite(value) ? value : 0;
      let raw = String(value ?? "").trim().replace(/[^\d.,-]/g, "");
      if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw)) {
        raw = raw.replace(/\./g, "").replace(",", ".");
      } else {
        raw = raw.replace(/,/g, "");
      }
      const num = Number(raw);
      return Number.isFinite(num) ? num : 0;
    }
    case "boolean":
      if (typeof value === "boolean") return value;
      return /^(1|true|yes|ya|aktif)$/i.test(String(value ?? "").trim());
    case "iso_date":
      return parseToIsoDate(value);
    case "array":
      if (Array.isArray(value)) return value;
      if (value === null || value === undefined || value === "") return [];
      return [value];
    default:
      return value;
  }
}

function remapSectionsSchema(sections, schema) {
  return sections.map((sec) => {
    const items = Array.isArray(sec.items)
      ? sec.items.map((item) => ({
          [schema.itemTypeKey]: item.item_type,
          [schema.contentKey]: item.content,
          [schema.itemOrderKey]: item.display_order,
        }))
      : [];
    return {
      [schema.sectionTypeKey]: sec.section_type,
      [schema.titleKey]: sec.title,
      [schema.visibilityKey]: sec.visibility,
      [schema.displayOrderKey]: sec.display_order,
      [schema.itemsKey]: items,
    };
  });
}

const ALLOWED_URL_MATCH_TYPES = new Set(["prefix", "contains", "regex"]);

function cleanUrlExtractRules(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const raw of input.slice(0, 20)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const targetField = String(raw.targetField ?? "").trim();
    const pattern = String(raw.pattern ?? "").trim().slice(0, 120);
    if (!isSafeKey(targetField) || !pattern) continue;
    const matchType = ALLOWED_URL_MATCH_TYPES.has(String(raw.matchType))
      ? String(raw.matchType)
      : "contains";
    const stripPrefix = String(raw.stripPrefix ?? "").slice(0, 64);
    const pick = raw.pick === "all" ? "all" : "first";
    const stripQuery = raw.stripQuery === true;
    out.push({ targetField, matchType, pattern, stripPrefix, pick, stripQuery });
  }
  return out;
}

function applyUrlExtractRules(urlValue, rules, out) {
  if (!Array.isArray(rules) || rules.length === 0) return;
  const list = Array.isArray(urlValue)
    ? urlValue
    : typeof urlValue === "string" && urlValue.trim()
      ? [urlValue.trim()]
      : [];
  const cleanedList = list.map((e) => String(e ?? "").trim()).filter(Boolean);
  if (cleanedList.length === 0) return;

  for (const rule of rules) {
    let matcher = null;
    if (rule.matchType === "prefix") {
      const pLower = rule.pattern.toLowerCase();
      matcher = (entry) => entry.toLowerCase().startsWith(pLower);
    } else if (rule.matchType === "contains") {
      const pLower = rule.pattern.toLowerCase();
      matcher = (entry) => entry.toLowerCase().includes(pLower);
    } else if (rule.matchType === "regex") {
      try {
        const rx = new RegExp(rule.pattern, "i");
        matcher = (entry) => rx.test(entry);
      } catch {
        continue;
      }
    }
    if (!matcher) continue;

    const matches = [];
    for (const entry of cleanedList) {
      if (!matcher(entry)) continue;
      let val = entry;
      if (rule.stripPrefix && val.toLowerCase().startsWith(rule.stripPrefix.toLowerCase())) {
        val = val.slice(rule.stripPrefix.length);
      }
      if (rule.stripQuery) {
        val = val.split("?")[0];
      }
      val = val.trim();
      if (val) matches.push(val);
    }

    if (matches.length === 0) continue;
    if (rule.pick === "all") {
      out[rule.targetField] = matches;
    } else if (!out[rule.targetField]) {
      out[rule.targetField] = matches[0];
    }
  }
}

export function normalizeMapperConfig(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const includeFields = Array.isArray(src.includeFields)
    ? [...new Set(src.includeFields.map((k) => String(k ?? "").trim()).filter(isSafeKey))].slice(0, 40)
    : [];
  return {
    splitUrlArray: src.splitUrlArray !== false,
    mapCustomCategory: src.mapCustomCategory !== false,
    flattenCustom: src.flattenCustom === true,
    urlExtractRules: cleanUrlExtractRules(src.urlExtractRules),
    nestedMappings: cleanNestedMappings(src.nestedMappings),
    removeNestedSource: src.removeNestedSource === true,
    fieldTypes: cleanFieldTypes(src.fieldTypes),
    sectionSchema: cleanSectionSchema(src.sectionSchema),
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

  if (mapper.urlExtractRules.length > 0 && out.url !== undefined) {
    applyUrlExtractRules(out.url, mapper.urlExtractRules, out);
  }

  if (out._custom && typeof out._custom === "object" && !Array.isArray(out._custom)) {
    if (mapper.flattenCustom) {
      for (const [ck, cv] of Object.entries(out._custom)) {
        if (!isSafeKey(ck)) continue;
        if (cv === undefined || cv === null || cv === "") continue;
        if (out[ck] === undefined || out[ck] === null || out[ck] === "") {
          out[ck] = cv;
        }
      }
    }
    if (mapper.mapCustomCategory) {
      const customCat = String(out._custom.category ?? "").trim();
      if (customCat && !out.category) {
        out.category = customCat;
      }
    }
  }

  // Nested dot-path mappings (e.g. "_custom.logo" -> "company_logo")
  for (const [fromPath, toPath] of Object.entries(mapper.nestedMappings)) {
    const val = getByPath(out, fromPath);
    if (val !== undefined) {
      setByPath(out, toPath, val);
      if (mapper.removeNestedSource && fromPath !== toPath) {
        const parts = fromPath.split(".").filter(Boolean);
        let cur = out;
        const parents = [];
        for (let i = 0; i < parts.length - 1; i++) {
          if (!cur || typeof cur !== "object" || Array.isArray(cur)) { cur = null; break; }
          parents.push([cur, parts[i]]);
          cur = cur[parts[i]];
        }
        if (cur && typeof cur === "object" && !Array.isArray(cur) && parts.length > 0) {
          delete cur[parts[parts.length - 1]];
          for (let i = parents.length - 1; i >= 0; i--) {
            const [parentObj, key] = parents[i];
            const child = parentObj[key];
            if (child && typeof child === "object" && !Array.isArray(child) && Object.keys(child).length === 0) {
              delete parentObj[key];
            }
          }
        }
      }
    }
  }

  // Description -> structured sections + optional customizable schema keys
  if (normalizer.mode !== "off" && typeof out.description === "string" && out.description.trim()) {
    const rawSections = normalizeDescriptionToSections(out.description, normalizer);
    if (rawSections.length > 0) {
      out[mapper.sectionSchema.sectionsKey] = remapSectionsSchema(rawSections, mapper.sectionSchema);
    }
  }

  // Type coercion rules (applied before final field renames so source names match intuitively)
  for (const [fieldPath, targetType] of Object.entries(mapper.fieldTypes)) {
    const val = getByPath(out, fieldPath);
    if (val !== undefined) {
      setByPath(out, fieldPath, coerceValue(val, targetType));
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
