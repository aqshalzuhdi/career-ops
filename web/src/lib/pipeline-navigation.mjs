import { statusToken } from "./pipeline-sankey.mjs";

const FILTER_KEYS = ["tab", "min", "sort", "dir", "q", "closed", "commute", "noremote", "nounknown"];

export function pipelineQuery(params, search) {
  const query = new URLSearchParams();
  const source = typeof params === "string" ? new URLSearchParams(params) : params;
  for (const key of FILTER_KEYS) {
    const raw = source instanceof URLSearchParams ? source.get(key) : source[key];

    const value = Array.isArray(raw) ? raw[0] : raw;

    if (typeof value === "string" && (value !== "" || key === "sort")) query.set(key, value);
  }
  if (search !== undefined) {
    if (search) query.set("q", search);
    else query.delete("q");
  }
  return query.toString();
}

export function trackerDetailHref(n, params, search) {
  const query = pipelineQuery(params, search);
  return `/pipeline/${encodeURIComponent(n)}${query ? `?${query}` : ""}`;
}

export const PIPELINE_TABS =  ([
  "INBOX",
  "ALL",
  "EVALUATED",
  "SPECULATIVE",
  "APPLIED",
  "RESPONDED",
  "ASSESSMENT",
  "INTERVIEW",
  "OFFER",
  "HIRED",
  "REJECTED",
  "DISCARDED",
  "SKIP",
  "OTHER",
]);

const RESIDUAL_TABS = new Set(["INBOX", "ALL", "OTHER"]);

const STAGE_TABS = new Set(PIPELINE_TABS.filter((tab) => !RESIDUAL_TABS.has(tab)));

export function rowOnPipelineTab(status, tab) {
  const token = statusToken(status);
  if (tab === "OTHER") return !STAGE_TABS.has(token);
  return token === tab;
}

export function pipelineTabCounts(rows) {
  const counts = new Map();
  for (const row of rows) {
    const token = statusToken(row.status);
    const key = STAGE_TABS.has(token) ? token : "OTHER";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function pipelineTab(raw) {
  const value = String((Array.isArray(raw) ? raw[0] : raw) ?? "").toUpperCase();
  return PIPELINE_TABS.find((t) => t === value) ?? "INBOX";
}

export function tabStripScrollLeft(strip, tab, scrollLeft) {
  if (tab.left < strip.left) return scrollLeft - (strip.left - tab.left);
  if (tab.right > strip.right) return scrollLeft + (tab.right - strip.right);
  return scrollLeft;
}
