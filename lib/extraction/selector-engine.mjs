import { applyTransforms, decodeEntities, resolveSafeUrl, stripHtml } from "./value-transformer.mjs";
import { validateSelectorSyntax } from "./schema-validator.mjs";

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr",
]);

function parseAttributes(attrStr) {
  const attrs = {};
  const re = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? "";
    attrs[name] = decodeEntities(val);
  }
  return attrs;
}

const MAX_NOT_DEPTH = 4;

/**
 * Split a selector string by a delimiter character ("," or whitespace) only at top-level
 * outside parentheses, brackets, and quotes.
 */
function splitSelectorTopLevel(input, mode) {
  const parts = [];
  let current = "";
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote = "";

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      current += ch;
      if (ch === quote && input[i - 1] !== "\\") quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === "(") {
      parenDepth++;
      current += ch;
      continue;
    }
    if (ch === ")" && parenDepth > 0) {
      parenDepth--;
      current += ch;
      continue;
    }
    if (ch === "[") {
      bracketDepth++;
      current += ch;
      continue;
    }
    if (ch === "]" && bracketDepth > 0) {
      bracketDepth--;
      current += ch;
      continue;
    }

    const isSplit =
      parenDepth === 0 &&
      bracketDepth === 0 &&
      (mode === "comma" ? ch === "," : /\s/.test(ch));

    if (isSplit) {
      const trimmed = current.trim();
      if (trimmed) parts.push(trimmed);
      current = "";
    } else {
      current += ch;
    }
  }
  const tail = current.trim();
  if (tail) parts.push(tail);
  return parts;
}

/**
 * Extract balanced :not(...) pseudo-class expressions without backtracking regexes.
 */
function extractNotPseudoClasses(selector) {
  const notContents = [];
  let rest = "";
  let i = 0;
  const lower = selector.toLowerCase();

  while (i < selector.length) {
    if (lower.startsWith(":not(", i)) {
      let j = i + 5;
      let depth = 1;
      let bracketDepth = 0;
      let quote = "";
      while (j < selector.length && depth > 0) {
        const ch = selector[j];
        if (quote) {
          if (ch === quote && selector[j - 1] !== "\\") quote = "";
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === "[") {
          bracketDepth++;
        } else if (ch === "]" && bracketDepth > 0) {
          bracketDepth--;
        } else if (bracketDepth === 0) {
          if (ch === "(") depth++;
          else if (ch === ")") depth--;
        }
        j++;
      }
      if (depth === 0) {
        notContents.push(selector.slice(i + 5, j - 1).trim());
        i = j;
        continue;
      }
    }
    rest += selector[i];
    i++;
  }

  return { rest, notContents };
}

/**
 * Parse a single simple selector token: tag, #id, .class, [attr], [attr=val], [attr*=val], [attr^=val], [attr$=val], and :not(...).
 */
function parseSimpleSelector(raw, depth = 0) {
  const s = raw.trim();
  const spec = { tag: "", id: "", classes: [], attrs: [], nots: [] };
  const { rest: withoutNots, notContents } = extractNotPseudoClasses(s);
  let rest = withoutNots;

  if (depth < MAX_NOT_DEPTH) {
    for (const innerList of notContents) {
      if (!innerList) continue;
      const items = splitSelectorTopLevel(innerList, "comma")
        .map((item) => parseSimpleSelector(item, depth + 1))
        .filter((sub) => sub.tag || sub.id || sub.classes.length > 0 || sub.attrs.length > 0 || sub.nots.length > 0);
      if (items.length > 0) spec.nots.push(items);
    }
  }

  rest = rest.replace(/\[([^\]]+)\]/g, (_, inner) => {
    const match = inner.trim().match(/^([a-zA-Z_:][\w:.-]*)\s*(\*=|\^=|\$=|=)?\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))?$/);
    if (match) {
      spec.attrs.push({
        name: match[1].toLowerCase(),
        op: match[2] || "exists",
        value: match[3] ?? match[4] ?? match[5] ?? "",
      });
    }
    return "";
  });

  rest = rest.replace(/#([a-zA-Z0-9_-]+)/g, (_, id) => {
    spec.id = id;
    return "";
  });

  rest = rest.replace(/\.([a-zA-Z0-9_-]+)/g, (_, cls) => {
    spec.classes.push(cls);
    return "";
  });

  const tag = rest.trim().toLowerCase();
  if (tag && tag !== "*") spec.tag = tag;
  return spec;
}

function matchesSimple(el, spec) {
  if (spec.tag && el.tag !== spec.tag) return false;
  if (spec.id && (el.attrs.id || "") !== spec.id) return false;
  if (spec.classes.length > 0) {
    const elClasses = new Set(String(el.attrs.class || "").split(/\s+/).filter(Boolean));
    for (const c of spec.classes) {
      if (!elClasses.has(c)) return false;
    }
  }
  for (const attr of spec.attrs) {
    if (!(attr.name in el.attrs)) return false;
    const val = String(el.attrs[attr.name] ?? "");
    if (attr.op === "=" && val !== attr.value) return false;
    if (attr.op === "*=" && !val.includes(attr.value)) return false;
    if (attr.op === "^=" && !val.startsWith(attr.value)) return false;
    if (attr.op === "$=" && !val.endsWith(attr.value)) return false;
  }
  if (spec.nots && spec.nots.length > 0) {
    for (const notGroup of spec.nots) {
      if (notGroup.some((subSpec) => matchesSimple(el, subSpec))) return false;
    }
  }
  return true;
}

/**
 * Extract lightweight element records { tag, attrs, innerHtml, outerHtml } from HTML.
 */
function parseAllElements(html) {
  const elements = [];
  const tagRe = /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>/gi;
  const stack = [];
  let m;

  while ((m = tagRe.exec(html)) !== null) {
    if (!m[2]) continue;
    const isClose = m[1] === "/";
    const tag = m[2].toLowerCase();
    const rawAttrs = m[3] || "";
    const isSelfClose = m[4] === "/" || VOID_TAGS.has(tag);

    if (!isClose) {
      const node = {
        tag,
        attrs: parseAttributes(rawAttrs),
        start: m.index,
        innerStart: m.index + m[0].length,
        end: m.index + m[0].length,
        innerEnd: m.index + m[0].length,
        parent: stack.length > 0 ? stack[stack.length - 1] : null,
      };
      elements.push(node);
      if (!isSelfClose) stack.push(node);
    } else {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) {
          const opened = stack[i];
          opened.innerEnd = m.index;
          opened.end = m.index + m[0].length;
          stack.splice(i);
          break;
        }
      }
    }
  }

  for (const el of elements) {
    el.innerHtml = html.slice(el.innerStart, el.innerEnd);
    el.outerHtml = html.slice(el.start, el.end);
  }
  return elements;
}

function isDescendantOf(el, ancestor) {
  let cur = el.parent;
  while (cur) {
    if (cur === ancestor) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * Match comma-separated CSS selectors (supporting descendant combinators) against HTML.
 *
 * @param {string} html
 * @param {string} selector
 * @returns {Array<{ tag: string, attrs: Record<string, string>, innerHtml: string, outerHtml: string }>}
 */
export function querySelectorAll(html, selector) {
  const s = String(selector ?? "").trim();
  if (!s) return [];
  const elements = parseAllElements(html);
  const groups = splitSelectorTopLevel(s, "comma");
  const matched = new Set();

  for (const group of groups) {
    // Support basic XPath conversion (e.g. //a[@class='x'] or //a/@href)
    if (group.startsWith("//") || group.startsWith(".//")) {
      const cleaned = group.replace(/^\.?\/\//, "").replace(/\/@([a-zA-Z0-9_-]+)$/, "");
      const xpathMatch = cleaned.match(/^([a-zA-Z0-9*_-]+)(?:\[@([a-zA-Z0-9_-]+)=['"]([^'"]+)['"]\])?$/);
      if (xpathMatch) {
        const tag = xpathMatch[1] === "*" ? "" : xpathMatch[1].toLowerCase();
        const attrName = xpathMatch[2]?.toLowerCase();
        const attrVal = xpathMatch[3];
        for (const el of elements) {
          if (tag && el.tag !== tag) continue;
          if (attrName && el.attrs[attrName] !== attrVal) continue;
          matched.add(el);
        }
      }
      continue;
    }

    const parts = splitSelectorTopLevel(group, "space").map((p) => parseSimpleSelector(p, 0));
    if (parts.length === 0) continue;

    let candidates = elements.filter((el) => matchesSimple(el, parts[parts.length - 1]));
    for (let i = parts.length - 2; i >= 0; i--) {
      const ancestorSpec = parts[i];
      candidates = candidates.filter((el) => {
        let cur = el.parent;
        while (cur) {
          if (matchesSimple(cur, ancestorSpec)) return true;
          cur = cur.parent;
        }
        return false;
      });
    }

    for (const el of candidates) {
      // Avoid duplicate nested self-match noise when exact outer matched
      if (![...matched].some((m) => m === el || isDescendantOf(el, m) && m.outerHtml === el.outerHtml)) {
        matched.add(el);
      }
    }
  }

  return [...matched];
}

/**
 * Extract a single field value from an HTML snippet according to field definition.
 *
 * @param {string} containerHtml
 * @param {Record<string, unknown>} fieldDef
 * @param {string} baseUrl
 * @returns {{ value: unknown, status: "matched" | "not_matched" | "invalid_selector" | "validation_failed", error?: string }}
 */
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const DEFAULT_EXTRACTION_TIMEZONE = "Asia/Jakarta";

function safeTimezone(tz) {
  const candidate = typeof tz === "string" && tz.trim() ? tz.trim() : DEFAULT_EXTRACTION_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_EXTRACTION_TIMEZONE;
  }
}

function formatDateToken(date, pattern, timeZone = DEFAULT_EXTRACTION_TIMEZONE) {
  const pad2 = (n) => String(n).padStart(2, "0");
  const tz = safeTimezone(timeZone);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const year = get("year");
  const monthIdx = Math.max(0, Math.min(11, get("month") - 1));
  const day = get("day");
  const hours = get("hour") === 24 ? 0 : get("hour");
  const minutes = get("minute");
  const seconds = get("second");
  const tokens = {
    YYYY: String(year),
    YY: String(year).slice(-2),
    MMMM: MONTHS_LONG[monthIdx],
    MMM: MONTHS_SHORT[monthIdx],
    MM: pad2(monthIdx + 1),
    M: String(monthIdx + 1),
    DD: pad2(day),
    D: String(day),
    HH: pad2(hours),
    H: String(hours),
    mm: pad2(minutes),
    m: String(minutes),
    ss: pad2(seconds),
    s: String(seconds),
  };
  return pattern.replace(/YYYY|YY|MMMM|MMM|MM|M|DD|D|HH|H|mm|m|ss|s/g, (t) => tokens[t] ?? t);
}

function resolveDefaultValue(rawDefault, now = new Date(), timeZone = DEFAULT_EXTRACTION_TIMEZONE) {
  if (typeof rawDefault !== "string" || !rawDefault.includes("{{")) {
    return rawDefault;
  }
  return rawDefault.replace(/\{\{\s*(now|today)(?::([^}]+))?\s*\}\}/gi, (_, kind, fmtRaw) => {
    const rawSpec = typeof fmtRaw === "string" ? fmtRaw.trim() : "";
    const [fmtPart, tzOverride] = rawSpec.split("|").map((s) => s.trim());
    const effectiveTz = tzOverride ? safeTimezone(tzOverride) : safeTimezone(timeZone);
    if (fmtPart) return formatDateToken(now, fmtPart, effectiveTz);
    return String(kind).toLowerCase() === "today"
      ? formatDateToken(now, "DD/MM/YYYY", effectiveTz)
      : formatDateToken(now, "YYYY-MM-DD HH:mm:ss", effectiveTz);
  });
}

export function extractFieldValue(containerHtml, fieldDef, baseUrl, opts = {}) {
  const effectiveTimeZone = opts?.timeZone || fieldDef?.timeZone || process.env.CAREER_OPS_DEFAULT_TIMEZONE || DEFAULT_EXTRACTION_TIMEZONE;
  const selector = String(fieldDef?.selector ?? "").trim();
  const strategy = String(fieldDef?.strategy ?? "text");
  const attrName = String(fieldDef?.attribute ?? "").trim().toLowerCase();

  const syn = validateSelectorSyntax(selector);
  if (!syn.valid) {
    return { value: "", status: "invalid_selector", error: syn.error };
  }

  // Handle regex directly on container HTML/text
  if (strategy === "regex") {
    const pattern = String(fieldDef?.pattern || "");
    try {
      const re = new RegExp(pattern, "i");
      const source = selector ? querySelectorAll(containerHtml, selector).map((e) => stripHtml(e.innerHtml)).join(" ") : stripHtml(containerHtml);
      const match = source.match(re);
      const hasDefault = fieldDef?.default !== undefined && fieldDef?.default !== "";
      if (!match) {
        return { value: hasDefault ? resolveDefaultValue(fieldDef.default, new Date(), effectiveTimeZone) : "", status: hasDefault ? "matched" : "not_matched" };
      }
      const raw = match[1] ?? match[0] ?? "";
      const transformed = applyTransforms(raw, fieldDef?.transform, { baseUrl });
      const isEmpty = transformed === null || transformed === undefined || transformed === "" || (Array.isArray(transformed) && transformed.length === 0);
      if (isEmpty) {
        if (hasDefault) {
          return { value: resolveDefaultValue(fieldDef.default, new Date(), effectiveTimeZone), status: "matched" };
        }
        return { value: transformed, status: fieldDef?.required ? "validation_failed" : "not_matched" };
      }
      return { value: transformed, status: "matched" };
    } catch {
      return { value: "", status: "invalid_selector", error: "Invalid regex pattern." };
    }
  }

  const targets = selector ? querySelectorAll(containerHtml, selector) : parseAllElements(containerHtml).slice(0, 1);
  if (targets.length === 0) {
    if (fieldDef?.default !== undefined && fieldDef?.default !== "") {
      return { value: resolveDefaultValue(fieldDef.default, new Date(), effectiveTimeZone), status: "matched" };
    }
    return { value: strategy.startsWith("multiple_") ? [] : "", status: "not_matched" };
  }

  let raw;
  switch (strategy) {
    case "attribute":
      raw = targets[0].attrs[attrName] ?? "";
      break;
    case "multiple_attribute":
      raw = targets.map((el) => el.attrs[attrName] ?? "").filter(Boolean);
      break;
    case "multiple_text":
      raw = targets.map((el) => stripHtml(el.innerHtml).replace(/\s+/g, " ").trim()).filter(Boolean);
      break;
    case "html_to_text":
      raw = stripHtml(targets[0].innerHtml).replace(/[ \t]+/g, " ").trim();
      break;
    case "text":
    default:
      raw = stripHtml(targets[0].innerHtml).replace(/\s+/g, " ").trim();
      break;
  }

  const transformed = applyTransforms(raw, fieldDef?.transform, { baseUrl });
  const finalVal =
    fieldDef?.target === "url" && typeof transformed === "string"
      ? resolveSafeUrl(transformed, baseUrl)
      : transformed;

  const isEmpty =
    finalVal === null ||
    finalVal === undefined ||
    finalVal === "" ||
    (Array.isArray(finalVal) && finalVal.length === 0);

  if (isEmpty) {
    if (fieldDef?.default !== undefined && fieldDef?.default !== "") {
      return { value: resolveDefaultValue(fieldDef.default, new Date(), effectiveTimeZone), status: "matched" };
    }
    return { value: finalVal, status: fieldDef?.required ? "validation_failed" : "not_matched" };
  }

  return { value: finalVal, status: "matched" };
}

/**
 * Extract listing items and map them into canonical Job objects plus custom values.
 *
 * @param {string} html
 * @param {Record<string, unknown>} extraction
 * @param {string} baseUrl
 * @param {string} [defaultCompany]
 * @returns {{ items: Array<{ job: Record<string, unknown>, custom: Record<string, unknown>, valid: boolean }>, matchedElements: number, fieldSummaries: Array<Record<string, unknown>> }}
 */
export function extractListingRecords(html, extraction, baseUrl, defaultCompany = "", opts = {}) {
  const itemSelector = String(extraction?.listing?.item_selector ?? "").trim();
  const subItemSelector = String(extraction?.listing?.sub_item_selector ?? "").trim();
  const fields = extraction?.listing?.fields && typeof extraction.listing.fields === "object"
    ? extraction.listing.fields
    : {};
  const containers = querySelectorAll(html, itemSelector);
  const maxRecords = Number(extraction?.limits?.max_records) || 100;
  const targets = [];
  for (const el of containers) {
    if (subItemSelector) {
      const subEls = querySelectorAll(el.outerHtml, subItemSelector);
      if (subEls.length > 0) {
        for (const subEl of subEls) {
          targets.push({ itemHtml: subEl.outerHtml, parentHtml: el.outerHtml });
        }
        continue;
      }
    }
    targets.push({ itemHtml: el.outerHtml, parentHtml: null });
  }

  const fieldStats = {};
  for (const [key, def] of Object.entries(fields)) {
    fieldStats[key] = {
      key,
      label: String(def?.label || key),
      selector: String(def?.selector || ""),
      status: "not_matched",
      matchedCount: 0,
      sampleValues: [],
    };
  }

  const items = [];
  for (const entry of targets.slice(0, maxRecords)) {
    const job = { company: defaultCompany || "" };
    const custom = {};
    let valid = true;

    for (const [key, def] of Object.entries(fields)) {
      let res;
      if (entry.parentHtml) {
        const defNoDefault = { ...def, default: undefined };
        res = extractFieldValue(entry.itemHtml, defNoDefault, baseUrl, opts);
        if (res.status === "not_matched" || res.status === "validation_failed") {
          const parentRes = extractFieldValue(entry.parentHtml, def, baseUrl, opts);
          if (parentRes.status === "matched" || parentRes.status === "invalid_selector") {
            res = parentRes;
          } else if (def?.default !== undefined && def?.default !== "") {
            res = { value: def.default, status: "matched" };
          }
        }
      } else {
        res = extractFieldValue(entry.itemHtml, def, baseUrl, opts);
      }
      const st = fieldStats[key];
      if (res.status === "invalid_selector") {
        st.status = "invalid_selector";
        st.error = res.error;
      } else if (res.status === "matched") {
        st.matchedCount += 1;
        if (st.status !== "invalid_selector") st.status = "matched";
        if (st.sampleValues.length < 3) {
          st.sampleValues.push(Array.isArray(res.value) ? res.value.join(", ") : String(res.value));
        }
      } else if (res.status === "validation_failed" && st.status === "not_matched") {
        st.status = "validation_failed";
      }

      if (def?.required && (res.status !== "matched" || !res.value)) {
        valid = false;
      }

      const target = String(def?.target || "custom");
      if (target === "custom") {
        if (res.value !== "" && res.value !== undefined) custom[key] = res.value;
      } else if (res.value !== "" && res.value !== undefined) {
        job[target] = res.value;
      }
    }

    if (!String(job.title || "").trim() || !String(job.url || "").trim()) {
      valid = false;
    }

    items.push({ job, custom, valid });
  }

  return {
    items,
    matchedElements: targets.length,
    fieldSummaries: Object.values(fieldStats),
  };
}

/**
 * Extract next pagination URL when strategy is next_link.
 *
 * @param {string} html
 * @param {Record<string, unknown>} pagination
 * @param {string} baseUrl
 * @returns {string}
 */
export function extractNextPageUrl(html, pagination, baseUrl) {
  if (!pagination || pagination.strategy !== "next_link") return "";
  const selector = String(pagination.selector || "").trim();
  if (!selector) return "";
  const els = querySelectorAll(html, selector);
  if (els.length === 0) return "";
  const href = els[0].attrs.href || "";
  return resolveSafeUrl(href, baseUrl);
}
