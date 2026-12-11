

import { normalizeUrl, postingUrlRelation } from "./core/url-key.mjs";
import { unwrapReportUrlToken } from "./core/report-url-token.mjs";

const REPORT_URL = /\*\*URL:\*\*[ \t]*(\S+)/;

export function suppressionKey(norm, company, role) {
  return `${norm(company, " ")}|${norm(role, " ")}`;
}

function postingId(raw) {
  const key = normalizeUrl(raw);
  return key ? { url:  (raw), host: new URL(key).host } : null;
}

function evaluatedPosting(app, readReport) {
  const fromCell = postingId(app?.url);
  if (fromCell) return fromCell;
  const report = readReport?.(app);
  const match = typeof report === "string" ? REPORT_URL.exec(report) : null;
  return match ? postingId(unwrapReportUrlToken(match[1])) : null;
}

export function evaluatedKeys(applications, norm, readReport) {
  const keys = new Map();
  for (const app of applications ?? []) {
    if (!norm(app?.company, " ")) continue;
    const key = suppressionKey(norm, app?.company ?? "", app?.role ?? "");
    
    let posting;
    const resolve = () => (posting === undefined ? (posting = evaluatedPosting(app, readReport)) : posting);
    const postings = keys.get(key);
    if (postings) postings.push(resolve);
    else keys.set(key, [resolve]);
  }
  return keys;
}

export function isEvaluated(keys, norm, company, title, url, aggregator) {
  if (!company || !norm(company, " ")) return false;
  const postings = keys.get(suppressionKey(norm, company, title));
  if (!postings) return false;
  const scanned = postingId(url);
  if (!scanned) return true;
  return postings.some((resolve) => {
    const evaluated = resolve();

    return !evaluated || !distinctPostings(evaluated, scanned, aggregator);
  });
}

function distinctPostings(a, b, aggregator) {
  if (aggregator && (aggregator.isAggregatorUrl(a.url) || aggregator.isAggregatorUrl(b.url))) {
    const idA = aggregator.aggregatorPostingId(a.url);
    const idB = aggregator.aggregatorPostingId(b.url);
    return Boolean(idA && idB && idA.domain === idB.domain && idA.id !== idB.id);
  }
  return a.host === b.host && postingUrlRelation(a.url, b.url) === "distinct";
}
