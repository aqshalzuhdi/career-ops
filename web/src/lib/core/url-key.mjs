

const TRACKING_PARAMS = [
  /^utm_/i, /^gh_src$/i, /^fbclid$/i, /^gclid$/i,
  /^mc_cid$/i, /^mc_eid$/i, /^igshid$/i, /^_hsenc$/i, /^_hsmi$/i, /^trk$/i, /^trackingid$/i,
  /^msclkid$/i, /^gbraid$/i, /^wbraid$/i, /^yclid$/i, /^ttclid$/i, /^twclid$/i, /^li_fat_id$/i, /^mkt_tok$/i,
];

function foldHostname(host) {
  const h = String(host).toLowerCase();
  return h.length > 1 && h.endsWith(".") && !h.endsWith("..") ? h.slice(0, -1) : h;
}

export function promoteKnownFragmentIdentity(url) {
  const match = /^#!?\/jobs?\/([^/?#]+)\/?(?:\?([^#]*))?$/i.exec(url.hash);
  if (!match) return;
  let jobId;
  try { jobId = decodeURIComponent(match[1]); } catch { return; }
  if (!jobId) return;
  if (match[2]) {
    const frag = new URLSearchParams(match[2]);
    const copied = new Set();
    for (const [name, value] of frag) {
      const lower = name.toLowerCase();
      if (!LANGUAGE_PARAMS.includes(lower) || copied.has(lower) || !value) continue;
      copied.add(lower);
      if (![...url.searchParams.keys()].some((k) => k.toLowerCase() === lower)) {
        url.searchParams.append(lower, value);
      }
    }
  }
  if (url.hostname.toLowerCase() === "app.mokahr.com") {
    url.searchParams.append("mokahr_job_id", jobId);
    return;
  }
  url.searchParams.append("_career_ops_fragment_job_id", jobId);
}

export function canonicalizeKnownPostingUrl(url) {
  const host = foldHostname(url.hostname);
  if (host !== "apply.careers.microsoft.com") return;
  const match = /^\/careers(?:\/job\/(\d+))?\/?$/i.exec(url.pathname);
  if (!match) return;
  const pid = match[1] ?? url.searchParams.get("pid");
  if (!pid || !/^\d+$/.test(pid)) return;
  url.hostname = host;
  url.pathname = "/careers";
  url.search = "";
  url.searchParams.set("pid", pid);
  url.searchParams.set("domain", "microsoft.com");
}

export function normalizeUrl(raw) {
  if (typeof raw !== "string") return "";
  const s = raw.trim();
  if (!s) return "";

  let u;
  try {
    u = new URL(s);
  } catch {
    return "";
  }

  if (u.protocol !== "http:" && u.protocol !== "https:") return "";

  u.protocol = "https:";
  u.hostname = foldHostname(u.hostname);
  promoteKnownFragmentIdentity(u);
  canonicalizeKnownPostingUrl(u);
  u.hash = "";

  const keep = [];
  for (const [k, v] of u.searchParams.entries()) {
    if (!TRACKING_PARAMS.some((re) => re.test(k))) keep.push([k, v]);
  }
  keep.sort((x, y) => (x[0] !== y[0] ? (x[0] < y[0] ? -1 : 1) : (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0)));
  u.search = "";
  for (const [k, v] of keep) u.searchParams.append(k, v);

  if (u.pathname.length > 1 && u.pathname.endsWith("/")) {
    u.pathname = u.pathname.slice(0, -1);
  }

  return u.toString();
}

export const LANGUAGE_PARAMS = ["language", "lang", "locale"];

function stripFragmentLanguage(url) {
  const match = /^#(!?)(\/jobs?\/[^/?#]+\/?)(?:\?([^#]*))?$/i.exec(url.hash);
  if (!match?.[3]) return { language: "", script: "" };
  const frag = new URLSearchParams(match[3]);
  let language = "";
  let script = "";
  let removed = false;
  for (const name of [...frag.keys()]) {
    if (!LANGUAGE_PARAMS.includes(name.toLowerCase())) continue;
    if (!language) {
      const rawValue = frag.get(name);
      language = languageSubtag(rawValue);
      script = postingScript(rawValue);
    }
    frag.delete(name);
    removed = true;
  }
  if (!removed) return { language: "", script: "" };
  const rest = frag.toString();
  url.hash = `#${match[1]}${match[2]}${rest ? `?${rest}` : ""}`;
  return { language, script };
}

export function postingLanguageKey(raw) {
  if (typeof raw !== "string") return { key: "", language: "", script: "" };
  let u;
  try { u = new URL(raw.trim()); } catch { return { key: normalizeUrl(raw), language: "", script: "" }; }
  let language = "";
  let script = "";
  for (const name of [...u.searchParams.keys()]) {
    if (!LANGUAGE_PARAMS.includes(name.toLowerCase())) continue;
    if (!language) {
      const raw = u.searchParams.get(name);
      language = languageSubtag(raw);
      script = postingScript(raw);
    }
    u.searchParams.delete(name);
  }
  const fromFragment = stripFragmentLanguage(u);
  if (!language && fromFragment.language) {
    language = fromFragment.language;
    script = fromFragment.script;
  }
  return { key: normalizeUrl(u.href), language, script };
}

export function postingScript(value) {
  if (typeof value !== "string") return "";
  const v = value.trim();
  if (!v) return "";
  let loc;
  try { loc = new Intl.Locale(v.replace(/_/g, "-")); } catch { return ""; }
  if (loc.script) return loc.script;
  if (!loc.region) return "";
  try { return loc.maximize().script || ""; } catch { return ""; }
}

export function languageSubtag(value) {
  if (typeof value !== "string") return "";
  const v = value.trim();
  if (!v) return "";
  try {
    return new Intl.Locale(v.replace(/_/g, "-")).language;
  } catch {
    return v.toLowerCase();
  }
}

export function postingUrlRelation(rawA, rawB) {
  const a = postingLanguageKey(rawA);
  const b = postingLanguageKey(rawB);
  if (!a.key || !b.key) return "no-key";
  if (a.key !== b.key && !sameJobSpelling(a.key, b.key)) return "distinct";
  if (a.language === b.language) {
    if (a.language && a.script && b.script && a.script !== b.script) return "distinct";
    return "same";
  }
  return a.language && b.language ? "distinct" : "one-sided-language";
}

const PATH_FOLD_HOSTS = /^(?:jobs\.(?:eu\.)?lever\.co|jobs\.ashbyhq\.com|apply\.workable\.com|[\w-]+\.wd[\w-]*\.myworkdayjobs\.com|wd[\w-]*\.myworkdaysite\.com|jobs\.jobvite\.com|[\w-]+\.teamtailor\.com|[\w-]+\.recruitee\.com)$/;

function sameJobSpelling(a, b) {
  const job = canonicalJobKey(a);
  if (!job || job !== canonicalJobKey(b)) return false;
  if (!job.includes("://")) return true;
  return PATH_FOLD_HOSTS.test(new URL(job).hostname) && new URL(a).search === new URL(b).search;
}

const SAME_JOB_TRACKING = [
  /^ref$/i, /^src$/i, /^source$/i,
  /^lever-origin$/i, /^lever-source$/i, /^rltr$/i,
];

const GREENHOUSE_BOARD_HOSTS = new Set([
  "boards.greenhouse.io",
  "boards.eu.greenhouse.io",
  "job-boards.greenhouse.io",
  "job-boards.eu.greenhouse.io",
  "boards-api.greenhouse.io",
]);

function linkedInCanonicalKey(raw) {
  let u;
  try { u = new URL(raw.trim()); } catch { return ""; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "";
  const host = foldHostname(u.hostname);
  if (!/(^|\.)linkedin\.com$/.test(host)) return "";
  const path = u.pathname.match(/^\/(?:jobs\/view\/((?:.*-)?)|comm\/jobs\/view\/)(\d+)\/?$/);
  let pathId = null;
  if (path) {
    const slug = path[1];
    const id = path[2];
    if (!(slug && id.length < 7)) pathId = id;
  }
  const current = u.searchParams.get("currentJobId");
  const id = pathId || (current && /^\d+$/.test(current) ? current : null);
  return id ? `linkedin.com:${id}` : "";
}

function greenhouseJobId(url) {
  let pathId = null;
  if (GREENHOUSE_BOARD_HOSTS.has(url.hostname)) {
    const match = url.pathname.match(/\/jobs\/(\d+)\/?$/);
    const token = /^\/embed\/job_app\/?$/.test(url.pathname) ? url.searchParams.get("token") : null;
    if (match) pathId = match[1];
    else if (token && /^\d+$/.test(token)) pathId = token;
  }
  const query = url.searchParams.get("gh_jid");
  const queryId = query && /^\d+$/.test(query) ? query : null;
  if (pathId && queryId && pathId !== queryId) return null;
  return pathId || queryId;
}

const SR_POSTING_ID = String.raw`([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)`;
const SR_PAGE_PATH = new RegExp(String.raw`^/([^/]+)/${SR_POSTING_ID}(?:-[^/]*)?/?$`, "i");
const SR_API_PATH = new RegExp(String.raw`^/v1/companies/([^/]+)/postings/${SR_POSTING_ID}/?$`, "i");

function smartRecruitersJobId(url) {
  let match = null;
  if (url.hostname === "jobs.smartrecruiters.com") {
    match = url.pathname.match(SR_PAGE_PATH);
  } else if (url.hostname === "api.smartrecruiters.com") {
    match = url.pathname.match(SR_API_PATH);
  }
  return match ? `${match[1].toLowerCase()}/${match[2].toLowerCase()}` : null;
}

function indeedJobId(url) {
  if (!/(^|\.)indeed\.com$/.test(url.hostname)) return null;
  const jk = url.searchParams.get("jk") ?? url.searchParams.get("vjk");
  return jk && /^[\w-]+$/.test(jk) ? jk : null;
}

function googleCareersId(url) {
  if (url.hostname !== "www.google.com" && url.hostname !== "google.com") return null;
  return /^\/about\/careers\/applications\/jobs\/results\/(\d+)(?:-[^/]*)?\/?$/i.exec(url.pathname)?.[1] ?? null;
}

export function canonicalJobKey(raw) {
  if (typeof raw !== "string") return "";
  const s = raw.trim();
  if (!s) return "";

  const linked = linkedInCanonicalKey(s);
  if (linked) return linked;

  let u;
  try { u = new URL(s); } catch { return ""; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return "";
  u.hostname = foldHostname(u.hostname);

  canonicalizeKnownPostingUrl(u);

  const google = googleCareersId(u);
  if (google) return `google-careers:${google}`;

  if (/\.icims\.com$/.test(u.hostname)) {
    for (const key of [...u.searchParams.keys()]) {
      if (/^(?:in_iframe|mobile|width|height|bga|wga|needsRedirect|jan1offset|jun1offset|hashed)$/i.test(key)) u.searchParams.delete(key);
    }
  }

  const indeed = indeedJobId(u);
  if (indeed) return `indeed.com:${indeed}`;

  const greenhouse = greenhouseJobId(u);
  if (greenhouse) return `greenhouse:${greenhouse}`;

  const smartRecruiters = smartRecruitersJobId(u);
  if (smartRecruiters) return `smartrecruiters:${smartRecruiters}`;

  if (u.hostname === "jobs.ashbyhq.com") {
    u.pathname = u.pathname.replace(/^(\/[^/]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/application\/*$/i, "$1");
  }

  for (const key of [...u.searchParams.keys()]) {
    const lower = key.toLowerCase();
    if (LANGUAGE_PARAMS.includes(lower) || SAME_JOB_TRACKING.some((re) => re.test(key))) {
      u.searchParams.delete(key);
    }
  }
  const normalized = normalizeUrl(u.href);
  if (!normalized) return "";
  const out = new URL(normalized);
  if (out.pathname.length > 1) {
    out.pathname = out.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  }
  if (/^jobs\.(?:eu\.)?lever\.co$/.test(out.hostname)) {
    out.pathname = out.pathname.replace(/^(\/[^/]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/apply$/, "$1");
  }
  if (out.hostname === "apply.workable.com") {
    out.pathname = out.pathname.replace(/^\/(?:[^/]+\/)?j\/([a-z0-9_-]+)(?:\/apply)?$/, "/j/$1");
  }
  if (/^[\w-]+\.wd[\w-]*\.myworkdayjobs\.com$/.test(out.hostname)) {
    out.pathname = out.pathname.replace(/^\/[a-z]{2}-[a-z]{2}(?=\/[^/]+\/job\/)/, "");
    out.pathname = out.pathname.replace(/^(\/[^/]+\/job\/.+?)\/apply(?:\/[^/]+)?$/, "$1");
  }
  if (/^wd[\w-]*\.myworkdaysite\.com$/.test(out.hostname)) {
    out.pathname = out.pathname.replace(/^\/[a-z]{2}-[a-z]{2}(?=\/recruiting\/[^/]+\/[^/]+\/job\/)/, "");
    out.pathname = out.pathname.replace(/^(\/recruiting\/[^/]+\/[^/]+\/job\/.+?)\/apply(?:\/[^/]+)?$/, "$1");
  }
  if (out.hostname === "jobs.jobvite.com") {
    out.pathname = out.pathname.replace(/^(\/[^/]+\/job\/[^/]+)\/apply$/, "$1");
  }
  if (/\.recruitee\.com$/.test(out.hostname)) {
    out.pathname = out.pathname.replace(/^((?:\/[a-z]{2}(?:-[a-z]{2})?)?\/o\/[^/]+)\/c\/new$/, "$1");
  }
  if (/\.teamtailor\.com$/.test(out.hostname)) {
    out.pathname = out.pathname.replace(/^((?:\/[a-z]{2}(?:-[a-z]{2})?)?\/jobs\/\d+[^/]*)\/applications\/new$/, "$1");
  }
  return out.toString();
}

export function postingKey(raw) {
  return canonicalJobKey(raw);
}

export default normalizeUrl;
