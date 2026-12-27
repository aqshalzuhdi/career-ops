import {
  ALLOWED_TRANSFORMS,
  CANONICAL_TARGETS,
  EXTRACTION_ENGINES,
  EXTRACTION_MODES,
  EXTRACTION_STRATEGIES,
  FIELD_TYPES,
  PAGINATION_STRATEGIES,
} from "./schema.mjs";

const FORBIDDEN_CODE_PATTERNS = [
  /\b(eval|Function|require|import|process|child_process)\s*\(/i,
  /<script\b/i,
  /javascript:/i,
];

function isValidHttpUrl(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Basic syntax validation for CSS selectors and XPath expressions.
 *
 * @param {string} selector
 * @returns {{ valid: boolean, kind: "css" | "xpath" | "empty", error?: string }}
 */
export function validateSelectorSyntax(selector) {
  const s = String(selector ?? "").trim();
  if (!s) return { valid: true, kind: "empty" };
  for (const pat of FORBIDDEN_CODE_PATTERNS) {
    if (pat.test(s)) {
      return { valid: false, kind: "css", error: "Selector contains disallowed script expression." };
    }
  }
  if (s.startsWith("//") || s.startsWith("(.//") || s.startsWith(".//")) {
    const open = (s.match(/\[/g) || []).length;
    const close = (s.match(/\]/g) || []).length;
    if (open !== close) return { valid: false, kind: "xpath", error: "Unbalanced brackets in XPath selector." };
    return { valid: true, kind: "xpath" };
  }
  const openB = (s.match(/\[/g) || []).length;
  const closeB = (s.match(/\]/g) || []).length;
  if (openB !== closeB) return { valid: false, kind: "css", error: "Unbalanced brackets in CSS selector." };
  const openP = (s.match(/\(/g) || []).length;
  const closeP = (s.match(/\)/g) || []).length;
  if (openP !== closeP) return { valid: false, kind: "css", error: "Unbalanced parentheses in CSS selector." };
  return { valid: true, kind: "css" };
}

function validateFieldsMap(fields, sectionName, errors, warnings) {
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    errors.push(`${sectionName}.fields must be an object mapping field keys to definitions.`);
    return;
  }
  for (const [key, def] of Object.entries(fields)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)) {
      errors.push(`${sectionName}.fields.${key}: invalid field key (use alphanumeric and underscore).`);
    }
    if (!def || typeof def !== "object" || Array.isArray(def)) {
      errors.push(`${sectionName}.fields.${key}: must be an object.`);
      continue;
    }
    const strategy = String(def.strategy || "text");
    if (!EXTRACTION_STRATEGIES.includes(strategy)) {
      errors.push(`${sectionName}.fields.${key}: unsupported strategy "${strategy}".`);
    }
    const type = String(def.type || "string");
    if (!FIELD_TYPES.includes(type)) {
      errors.push(`${sectionName}.fields.${key}: unsupported type "${type}".`);
    }
    const target = String(def.target || "custom");
    if (!CANONICAL_TARGETS.includes(target)) {
      errors.push(`${sectionName}.fields.${key}: unsupported target "${target}".`);
    }
    if (strategy === "attribute" || strategy === "multiple_attribute") {
      if (!def.attribute || typeof def.attribute !== "string" || !def.attribute.trim()) {
        errors.push(`${sectionName}.fields.${key}: attribute name is required for strategy "${strategy}".`);
      }
    }
    if (strategy === "regex") {
      const pattern = String(def.pattern || "");
      if (!pattern) {
        errors.push(`${sectionName}.fields.${key}: regex pattern is required for strategy "regex".`);
      } else {
        try {
          new RegExp(pattern);
        } catch {
          errors.push(`${sectionName}.fields.${key}: invalid regex pattern.`);
        }
      }
    }
    const selCheck = validateSelectorSyntax(String(def.selector || ""));
    if (!selCheck.valid) {
      errors.push(`${sectionName}.fields.${key}: ${selCheck.error}`);
    }
    if (def.transform !== undefined) {
      if (!Array.isArray(def.transform)) {
        errors.push(`${sectionName}.fields.${key}: transform must be an array.`);
      } else {
        for (const t of def.transform) {
          const op = typeof t === "string" ? t : String(t?.op || "");
          if (!ALLOWED_TRANSFORMS.includes(op)) {
            errors.push(`${sectionName}.fields.${key}: unsupported transform "${op}".`);
          }
          if (op === "regex_extract" && typeof t === "object" && t?.pattern) {
            try {
              new RegExp(String(t.pattern));
            } catch {
              errors.push(`${sectionName}.fields.${key}: invalid regex_extract pattern.`);
            }
          }
          if (op === "regex_replace" && typeof t === "object" && t !== null) {
            const pat = String(t.pattern ?? "");
            const flags = t.flags !== undefined ? String(t.flags).replace(/[^gimsuy]/g, "") : "gi";
            if (!pat || pat.length > 300) {
              errors.push(`${sectionName}.fields.${key}: regex_replace pattern must be 1-300 chars.`);
            } else {
              try {
                new RegExp(pat, flags);
              } catch {
                errors.push(`${sectionName}.fields.${key}: invalid regex_replace pattern.`);
              }
            }
          }
        }
      }
    }
    if (typeof def.default === "string" && FORBIDDEN_CODE_PATTERNS.some((p) => p.test(def.default))) {
      errors.push(`${sectionName}.fields.${key}: default value contains disallowed content.`);
    }
    if (strategy === "text" && target === "url") {
      warnings.push(`${sectionName}.fields.${key}: URL field typically uses strategy "attribute" with attribute "href".`);
    }
  }
}

/**
 * Validate a portal extraction schema configuration.
 *
 * @param {unknown} extraction
 * @param {{ fallbackUrl?: string }} [opts]
 * @returns {{ valid: boolean, errors: string[], warnings: string[] }}
 */
export function validateExtractionSchema(extraction, opts = {}) {
  const errors = [];
  const warnings = [];

  if (!extraction || typeof extraction !== "object" || Array.isArray(extraction)) {
    return { valid: false, errors: ["extraction must be an object."], warnings };
  }

  const mode = String(extraction.mode || "default");
  if (!EXTRACTION_MODES.includes(mode)) {
    errors.push(`Unsupported extraction.mode "${mode}".`);
  }

  const engine = String(extraction.engine || "auto");
  if (!EXTRACTION_ENGINES.includes(engine)) {
    errors.push(`Unsupported extraction.engine "${engine}".`);
  }

  if (mode === "default") {
    if (extraction.engine === "http_json" || (extraction.request && typeof extraction.request === "object")) {
    const req = extraction.request && typeof extraction.request === "object" ? extraction.request : {};
    const reqUrl = String(req.url || extraction.listing?.url || opts.fallbackUrl || "").trim();
    if (!isValidHttpUrl(reqUrl)) {
      errors.push("request.url must be a valid http:// or https:// URL for http_json engine.");
    }
    const method = String(req.method || "POST").toUpperCase();
    if (method !== "GET" && method !== "POST") {
      errors.push('request.method must be "GET" or "POST".');
    }
    if (method === "POST") {
      const tpl = String(req.body_template || "").trim();
      if (tpl) {
        if (FORBIDDEN_CODE_PATTERNS.some((p) => p.test(tpl))) {
          errors.push("request.body_template contains disallowed script expression.");
        } else {
          const sample = tpl.replace(/\{\{\s*page\s*\}\}/gi, "1").replace(/\{\{\s*pageSize\s*\}\}/gi, "10");
          try {
            JSON.parse(sample);
          } catch {
            errors.push("request.body_template must be valid JSON (after replacing {{page}} / {{pageSize}}).");
          }
        }
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
  }

  const listing = extraction.listing;
  if (!listing || typeof listing !== "object" || Array.isArray(listing)) {
    errors.push("extraction.listing is required when mode is schema.");
  } else {
    const targetUrl = String(listing.url || opts.fallbackUrl || "").trim();
    if (!targetUrl || !isValidHttpUrl(targetUrl)) {
      errors.push("extraction.listing.url (or portal careers_url) must be a valid HTTP(S) URL.");
    }
    const itemSel = String(listing.item_selector || "").trim();
    if (!itemSel && extraction.engine !== "http_json") {
      errors.push("extraction.listing.item_selector is required.");
    } else if (itemSel) {
      const check = validateSelectorSyntax(itemSel);
      if (!check.valid) errors.push(`extraction.listing.item_selector: ${check.error}`);
    }
    const subItemSel = String(listing.sub_item_selector || "").trim();
    if (subItemSel) {
      const subCheck = validateSelectorSyntax(subItemSel);
      if (!subCheck.valid) errors.push(`extraction.listing.sub_item_selector: ${subCheck.error}`);
    }
    validateFieldsMap(listing.fields, "extraction.listing", errors, warnings);

    const fieldDefs = Object.values(listing.fields || {});
    const hasTitle = fieldDefs.some((f) => f && f.target === "title");
    const hasUrl = fieldDefs.some((f) => f && f.target === "url");
    if (!hasTitle) errors.push('extraction.listing.fields must include a field mapped to target "title".');
    if (!hasUrl) errors.push('extraction.listing.fields must include a field mapped to target "url".');
  }

  if (extraction.detail && extraction.detail.enabled) {
    validateFieldsMap(extraction.detail.fields || {}, "extraction.detail", errors, warnings);
  }

  if (extraction.pagination) {
    const pStrat = String(extraction.pagination.strategy || "none");
    if (!PAGINATION_STRATEGIES.includes(pStrat)) {
      errors.push(`Unsupported pagination.strategy "${pStrat}".`);
    }
    if (
      (pStrat === "next_link" || pStrat === "next_click" || pStrat === "load_more") &&
      !String(extraction.pagination.selector || "").trim()
    ) {
      errors.push(`pagination.selector is required for ${pStrat} strategy.`);
    }
    if ((pStrat === "next_click" || pStrat === "load_more") && String(extraction.engine || "") === "http") {
      warnings.push(`pagination.strategy "${pStrat}" requires Playwright engine; switching to playwright at runtime.`);
    }
    if (pStrat === "page_path") {
      const tpl = String(extraction.pagination.path_template || "").trim();
      if (tpl) {
        if (!tpl.includes("{page}")) {
          errors.push('pagination.path_template must include "{page}" placeholder for page_path strategy.');
        }
        if (FORBIDDEN_CODE_PATTERNS.some((p) => p.test(tpl))) {
          errors.push("pagination.path_template contains disallowed content.");
        }
      }
    }
    if (extraction.pagination.selector) {
      const check = validateSelectorSyntax(String(extraction.pagination.selector));
      if (!check.valid) errors.push(`pagination.selector: ${check.error}`);
    }
    const maxPages = Number(extraction.pagination.max_pages);
    if (Number.isFinite(maxPages) && (maxPages < 1 || maxPages > 100)) {
      errors.push("pagination.max_pages must be between 1 and 100.");
    }
  }

  if (extraction.limits && typeof extraction.limits === "object") {
    const delay = Number(extraction.limits.request_delay_ms);
    if (Number.isFinite(delay) && delay < 200) {
      errors.push("limits.request_delay_ms must be at least 200 ms.");
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}
