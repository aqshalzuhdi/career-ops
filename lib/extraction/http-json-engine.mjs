import { applyTransforms, stripHtml } from "./value-transformer.mjs";

const MAX_JSON_BYTES = 8 * 1024 * 1024;
const ALLOWED_REQUEST_HEADERS = new Set([
  "content-type",
  "accept",
  "accept-language",
  "origin",
  "referer",
  "x-requested-with",
  "user-agent",
]);

/**
 * Safely traverse an object using dot notation (e.g. "d", "data.items", "items.0.title").
 * Rejects prototype-pollution keys.
 */
/**
 * Parse JSON tolerating non-standard backslash escapes emitted by legacy ASP.NET/Java
 * serializers (e.g. \<, \>, \& inside HTML strings) without using eval.
 */
export function safeJsonParse(rawText) {
  const s = String(rawText ?? "").trim();
  if (!s) throw new Error("Empty JSON response.");
  try {
    return JSON.parse(s);
  } catch {
    const sanitized = s.replace(/\\([^"\\/bfnrtu])/g, "$1");
    return JSON.parse(sanitized);
  }
}

export function getByDotPath(obj, dotPath) {
  const path = String(dotPath ?? "").trim();
  if (!path) return obj;
  const parts = path.split(".").map((p) => p.trim()).filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (part === "__proto__" || part === "constructor" || part === "prototype") return undefined;
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur) && /^\d+$/.test(part)) {
      cur = cur[Number(part)];
    } else if (typeof cur === "object") {
      cur = cur[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

/**
 * Replace {{page}} and {{pageSize}} placeholders in a JSON body template safely.
 */
export function renderBodyTemplate(template, { pageNum = 1, pageSize = 20 } = {}) {
  const safePage = Math.max(1, Math.floor(Number(pageNum) || 1));
  const safeSize = Math.max(1, Math.min(200, Math.floor(Number(pageSize) || 20)));
  return String(template ?? "")
    .replace(/\{\{\s*page\s*\}\}/gi, String(safePage))
    .replace(/\{\{\s*pageSize\s*\}\}/gi, String(safeSize));
}

/**
 * Replace {{field.path}} placeholders inside a URL template using item fields.
 */
export function renderUrlTemplate(template, item) {
  return String(template ?? "").replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
    const val = getByDotPath(item, key);
    return val === null || val === undefined ? "" : encodeURIComponent(String(val).trim());
  });
}

/**
 * Replace {{field.path}} placeholders for plain text fields (no URL-encoding).
 */
export function renderTextTemplate(template, item) {
  return String(template ?? "").replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) => {
    const val = getByDotPath(item, key);
    return val === null || val === undefined ? "" : String(val).trim();
  });
}

function findFirstObjectArray(obj, maxDepth = 4, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > maxDepth) return [];
  if (Array.isArray(obj)) {
    if (obj.length > 0 && typeof obj[0] === "object" && obj[0] !== null) return obj;
    return [];
  }
  for (const val of Object.values(obj)) {
    if (Array.isArray(val) && val.length > 0 && typeof val[0] === "object" && val[0] !== null) {
      return val;
    }
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === "object" && !Array.isArray(val)) {
      const nested = findFirstObjectArray(val, maxDepth, depth + 1);
      if (nested.length > 0) return nested;
    }
  }
  return [];
}

/**
 * Unwrap API JSON responses including ASP.NET WebMethod wrappers ({ d: "...[space2]..." }).
 */
export function unwrapJsonPayload(rawJson, unwrapCfg = {}) {
  const rootPath = String(unwrapCfg?.root_path ?? "").trim();
  const splitDelimiter = String(unwrapCfg?.split_delimiter ?? "");
  const hasSegIdx =
    unwrapCfg?.segment_index !== undefined &&
    unwrapCfg?.segment_index !== null &&
    unwrapCfg?.segment_index !== "";
  const segIdx = hasSegIdx ? Number(unwrapCfg.segment_index) : -1;
  const itemsPath = String(unwrapCfg?.items_path ?? "").trim();

  let target = rootPath ? getByDotPath(rawJson, rootPath) : rawJson;
  let segments = [target];

  if (typeof target === "string") {
    const rawParts = splitDelimiter ? target.split(splitDelimiter) : [target];
    segments = rawParts
      .map((part) => {
        const s = part.trim();
        if (!s) return null;
        try {
          return safeJsonParse(s);
        } catch {
          return null;
        }
      })
      .filter((p) => p !== null);
  }

  let selectedSegment = target;
  if (hasSegIdx && Number.isInteger(segIdx) && segIdx >= 0 && segIdx < segments.length) {
    selectedSegment = segments[segIdx];
  } else if (itemsPath) {
    const found = segments.find((seg) => {
      const arr = getByDotPath(seg, itemsPath);
      return Array.isArray(arr);
    });
    selectedSegment = found ?? segments[0] ?? target;
  } else {
    let best = segments[0] ?? target;
    let bestLen = -1;
    for (const seg of segments) {
      const arr = findFirstObjectArray(seg);
      if (arr.length > bestLen) {
        best = seg;
        bestLen = arr.length;
      }
    }
    selectedSegment = best;
  }

  let items = itemsPath ? getByDotPath(selectedSegment, itemsPath) : findFirstObjectArray(selectedSegment);
  if (!Array.isArray(items)) items = [];

  const segmentSummaries = segments.map((seg, idx) => {
    if (!seg || typeof seg !== "object" || Array.isArray(seg)) {
      return { index: idx, keys: [], arrays: [] };
    }
    const keys = Object.keys(seg).slice(0, 30);
    const arrays = Object.entries(seg)
      .filter(([, v]) => Array.isArray(v))
      .map(([k, v]) => ({ key: k, length: v.length }));
    return { index: idx, keys, arrays };
  });

  return {
    segmentCount: segments.length,
    segmentSummaries,
    selectedSegment,
    items,
  };
}

/**
 * Filter outbound headers against a strict safe allowlist.
 */
export function sanitizeRequestHeaders(rawHeaders) {
  const headers = {
    Accept: "application/json, text/plain, */*",
    "Content-Type": "application/json; charset=utf-8",
    "User-Agent": "Mozilla/5.0 (compatible; CareerOpsBot/1.0)",
  };
  if (!rawHeaders || typeof rawHeaders !== "object" || Array.isArray(rawHeaders)) return headers;
  for (const [k, v] of Object.entries(rawHeaders)) {
    const lower = String(k).trim().toLowerCase();
    if (!ALLOWED_REQUEST_HEADERS.has(lower)) continue;
    const val = String(v ?? "").replace(/[\r\n]/g, "").trim();
    if (!val) continue;
    headers[k] = val;
  }
  return headers;
}

/**
 * Execute a GET/POST JSON API request with SSRF guard and response size cap.
 */
export async function fetchHttpJsonPayload(url, extraction, { pageNum = 1, pageSize = 20, validateUrlFn } = {}) {
  const reqCfg = extraction?.request && typeof extraction.request === "object" ? extraction.request : {};
  const targetUrl = String(reqCfg.url || url || "").trim();
  if (typeof validateUrlFn === "function") {
    validateUrlFn(targetUrl);
  }
  const method = String(reqCfg.method || "GET").toUpperCase() === "POST" ? "POST" : "GET";
  const headers = sanitizeRequestHeaders(reqCfg.headers);
  const timeoutMs = Math.max(3000, Math.min(60000, Number(extraction?.limits?.timeout_ms) || 25000));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const init = {
      method,
      headers,
      redirect: "follow",
      signal: controller.signal,
    };
    if (method === "POST") {
      const rendered = renderBodyTemplate(reqCfg.body_template || "{}", {
        pageNum,
        pageSize: reqCfg.page_size || pageSize,
      });
      // Validate rendered body is valid JSON before sending
      JSON.parse(rendered);
      init.body = rendered;
    }

    const res = await fetch(targetUrl, init);
    if (!res.ok) {
      let snippet = "";
      try {
        const rawErr = (await res.text()).slice(0, 600).trim();
        if (rawErr) {
          try {
            const parsedErr = JSON.parse(rawErr);
            const msg = parsedErr?.message ?? parsedErr?.error ?? "";
            snippet = String(typeof msg === "string" ? msg : rawErr);
          } catch {
            snippet = rawErr.replace(/<[^>]*>/g, " ");
          }
          snippet = snippet.replace(/\s+/g, " ").trim().slice(0, 240);
        }
      } catch {
      }
      const err = new Error(`HTTP ${res.status} fetching ${targetUrl}${snippet ? `: ${snippet}` : ""}`);
      err.code = "UPSTREAM_HTTP_ERROR";
      err.upstreamStatus = res.status;
      if (snippet) err.upstreamDetail = snippet;
      throw err;
    }
    const text = await res.text();
    if (Buffer.byteLength(text, "utf8") > MAX_JSON_BYTES) {
      throw new Error("JSON response exceeded 8 MB safety limit.");
    }
    const json = safeJsonParse(text);
    return {
      engine: "http_json",
      method,
      url: targetUrl,
      json,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Extract canonical jobs & custom fields from a JSON API payload using schema.listing.fields.
 */
export function extractJsonRecords(rawJson, extraction, baseUrl, defaultCompany = "") {
  const unwrapCfg = extraction?.response_unwrap && typeof extraction.response_unwrap === "object"
    ? extraction.response_unwrap
    : {};
  const { items, segmentCount } = unwrapJsonPayload(rawJson, unwrapCfg);
  const fields = extraction?.listing?.fields && typeof extraction.listing.fields === "object"
    ? extraction.listing.fields
    : {};

  const fieldStats = new Map();
  for (const [key, def] of Object.entries(fields)) {
    fieldStats.set(key, {
      key,
      label: String(def?.label || key),
      selector: String(def?.selector || ""),
      status: "not_matched",
      matchedCount: 0,
      sampleValues: [],
    });
  }

  const outItems = [];
  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== "object") continue;
    const job = { company: defaultCompany || "" };
    const custom = {};
    let valid = true;

    for (const [key, def] of Object.entries(fields)) {
      const stat = fieldStats.get(key);
      const path = String(def?.selector || key).trim();
      let val;
      if (def?.strategy === "regex" && typeof def?.pattern === "string" && def.pattern.includes("{{")) {
        const isUrlField = def?.target === "url" || def?.type === "url";
        val = isUrlField ? renderUrlTemplate(def.pattern, rawItem) : renderTextTemplate(def.pattern, rawItem);
      } else {
        val = getByDotPath(rawItem, path);
        if (val === undefined || val === null || val === "") {
          if (def?.default !== undefined && def?.default !== "") val = def.default;
          else val = "";
        }
      }
      if (def?.strategy === "html_to_text" && typeof val === "string") {
        val = stripHtml(val);
      }
      if (Array.isArray(val)) {
        val = val.map((v) => String(v ?? "").trim()).filter(Boolean).join(", ");
      }
      const transformed = applyTransforms(val, def?.transform, { baseUrl });
      const strVal = transformed === null || transformed === undefined ? "" : String(transformed).trim();
      if (strVal) {
        stat.matchedCount++;
        stat.status = "matched";
        if (stat.sampleValues.length < 3) stat.sampleValues.push(strVal.slice(0, 120));
      } else if (def?.required === true) {
        valid = false;
      }

      const target = String(def?.target || "custom");
      if (target === "custom") {
        custom[key] = transformed;
      } else {
        job[target] = transformed;
      }
    }

    if (!job.title || !job.url) valid = false;
    outItems.push({ job, custom, valid });
  }

  const detectedKeys = items.length > 0 && items[0] && typeof items[0] === "object"
    ? Object.keys(items[0]).slice(0, 40)
    : [];

  return {
    matchedElements: items.length,
    segmentCount,
    detectedKeys,
    items: outItems,
    fieldSummaries: [...fieldStats.values()],
  };
}
