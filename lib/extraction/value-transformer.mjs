const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/**
 * Decode basic HTML entities safely without DOM execution.
 *
 * @param {string} input
 * @returns {string}
 */
export function decodeEntities(input) {
  return String(input ?? "").replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? full;
  });
}

/**
 * Strip HTML tags and script/style blocks to plain readable text.
 *
 * @param {string} input
 * @returns {string}
 */
export function stripHtml(input) {
  return decodeEntities(
    String(input ?? "")
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  );
}

/**
 * Resolve a relative or protocol-relative URL against a base HTTP(S) URL.
 * Returns empty string for non-HTTP(S) schemes.
 *
 * @param {string} raw
 * @param {string} baseUrl
 * @returns {string}
 */
export function resolveSafeUrl(raw, baseUrl) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (/^(javascript|data|vbscript|mailto|tel):/i.test(s)) return "";
  try {
    const resolved = baseUrl ? new URL(s, baseUrl) : new URL(s);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return "";
    return resolved.href;
  } catch {
    return "";
  }
}

/**
 * Parse a date string into ISO YYYY-MM-DD when valid, otherwise return original trimmed string.
 *
 * @param {string} raw
 * @returns {string}
 */
export function parseDateValue(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return s;
}

/**
 * Parse a numeric value from text (e.g. "IDR 8,500,000" -> 8500000).
 *
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseNumberValue(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw ?? "").replace(/[^0-9.,-]/g, "").trim();
  if (!cleaned) return null;
  // Normalize comma thousands vs decimal
  const normalized = cleaned.includes(",") && cleaned.includes(".")
    ? cleaned.replace(/,/g, "")
    : cleaned.replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const num = Number.parseFloat(normalized);
  return Number.isFinite(num) ? num : null;
}

/**
 * Apply an allowlisted declarative transform pipeline to an extracted value.
 * Supports string shorthand names ("trim") or object descriptors ({ op: "regex_extract", pattern: "..." }).
 *
 * @param {unknown} value
 * @param {Array<string | Record<string, unknown>>} [transforms]
 * @param {{ baseUrl?: string }} [ctx]
 * @returns {unknown}
 */
export function applyTransforms(value, transforms = [], ctx = {}) {
  if (!Array.isArray(transforms) || transforms.length === 0) return value;

  let current = value;
  for (const step of transforms) {
    const op = typeof step === "string" ? step : String(step?.op || "");
    const applyOne = (item) => {
      const str = String(item ?? "");
      switch (op) {
        case "trim":
          return str.trim();
        case "normalize_whitespace":
          return str.replace(/\s+/g, " ").trim();
        case "lowercase":
          return str.toLowerCase();
        case "uppercase":
          return str.toUpperCase();
        case "strip_html":
          return stripHtml(str);
        case "decode_entities":
          return decodeEntities(str);
        case "resolve_url":
          return resolveSafeUrl(str, ctx.baseUrl || "");
        case "parse_number": {
          const n = parseNumberValue(str);
          return n === null ? "" : n;
        }
        case "parse_date":
          return parseDateValue(str);
        case "regex_extract": {
          const pattern = typeof step === "object" && step ? String(step.pattern || "") : "";
          const group = typeof step === "object" && step && Number.isInteger(step.group) ? Number(step.group) : 1;
          if (!pattern) return str;
          try {
            const re = new RegExp(pattern, "i");
            const match = str.match(re);
            if (!match) return "";
            return match[group] ?? match[0] ?? "";
          } catch {
            return str;
          }
        }
        case "regex_replace": {
          const pattern = typeof step === "object" && step ? String(step.pattern || "") : "";
          if (!pattern || pattern.length > 300) return str;
          const replacement = typeof step === "object" && step && typeof step.replace === "string" ? step.replace : "";
          const rawFlags = typeof step === "object" && step && typeof step.flags === "string" ? step.flags : "gi";
          const flags = rawFlags.replace(/[^gimsuy]/g, "") || "gi";
          try {
            const re = new RegExp(pattern, flags);
            return str.replace(re, replacement);
          } catch {
            return str;
          }
        }
        case "map_value": {
          if (typeof step === "object" && step && step.map && typeof step.map === "object") {
            const key = str.trim().toLowerCase();
            for (const [k, v] of Object.entries(step.map)) {
              if (k.trim().toLowerCase() === key) return v;
            }
          }
          return item;
        }
        default:
          return item;
      }
    };

    current = Array.isArray(current) ? current.map(applyOne) : applyOne(current);
  }
  return current;
}
