

function unescapeDestination(text) {
  return text.replace(/\\([\\()<> ])/g, "$1");
}

function linkDestination(raw) {
  const value = String(raw).trimStart();
  if (value.startsWith("<")) {
    for (let i = 1; i < value.length; i++) {
      if (value[i] === "\\") i++;
      else if (value[i] === ">") return unescapeDestination(value.slice(1, i));
    }
    return null;
  }

  let depth = 0;
  let end = value.length;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "\\") {
      i++;
      continue;
    }
    if (value[i] === "(") depth++;
    else if (value[i] === ")" && depth > 0) depth--;
    else if (/\s/.test(value[i]) && depth === 0) {
      end = i;
      break;
    }
  }
  const destination = value.slice(0, end).trim();
  return destination ? unescapeDestination(destination) : null;
}

function markdownLinks(value) {
  const links = [];
  let cursor = 0;
  while (cursor < value.length) {
    const labelStart = value.indexOf("[", cursor);
    if (labelStart === -1) break;

    let labelEnd = -1;
    for (let i = labelStart + 1; i < value.length; i++) {
      if (value[i] === "\\") i++;
      else if (value[i] === "]") {
        labelEnd = i;
        break;
      }
    }
    if (labelEnd === -1 || value[labelEnd + 1] !== "(") {
      cursor = labelStart + 1;
      continue;
    }

    let depth = 1;
    let linkEnd = -1;
    for (let i = labelEnd + 2; i < value.length; i++) {
      if (value[i] === "\\") i++;
      else if (value[i] === "(") depth++;
      else if (value[i] === ")" && --depth === 0) {
        linkEnd = i;
        break;
      }
    }
    if (linkEnd === -1) {
      cursor = labelStart + 1;
      continue;
    }

    const target = linkDestination(value.slice(labelEnd + 2, linkEnd));
    if (target != null) links.push({ target, start: labelStart, end: linkEnd + 1 });
    cursor = linkEnd + 1;
  }
  return links;
}

function markdownLinkTargets(value) {
  return markdownLinks(value).map((link) => link.target);
}

function firstHttpMarkdownTarget(value) {

  const hrefs = markdownLinkTargets(value).map((target) => String(target).trim().replace(/^<|>$/g, ""));
  return hrefs.find((href) => /^https?:\/\//i.test(href)) ?? null;
}

export function firstMarkdownLinkTarget(cell) {
  return markdownLinkTargets(String(cell ?? ""))[0] ?? null;
}

export function soleMarkdownLinkTarget(cell) {
  const value = String(cell ?? "").trim();
  const links = markdownLinks(value);
  if (links.length !== 1 || links[0].start !== 0 || links[0].end !== value.length) return null;
  return links[0].target;
}

export function readTrackerUrl(cell) {
  const value = String(cell ?? "").trim();
  if (!value) return "";

  if (isBareHttpUrl(value)) return value;
  return firstHttpMarkdownTarget(value) ?? value;
}

function isBareHttpUrl(value) {
  return /^https?:\/\//i.test(value);
}

export function postingHref(cell) {
  const value = String(cell ?? "").trim();
  if (!value || value === "-" || value === "-") return "";
  if (isBareHttpUrl(value)) return value.split(/\s/)[0];
  return firstHttpMarkdownTarget(value) ?? "";
}

export function postingLabel(href) {
  try {
    const host = new URL(href).host.replace(/^www\./i, "");
    return host || "posting";
  } catch {
    return "posting";
  }
}

export function resolvePostingUrl(trackerCell, reportField) {
  return postingHref(trackerCell) || postingHref(reportField) || "";
}

export function applyPostingUrl(reportField, trackerCell, applyLink = "") {
  const fromTracker = postingUrl(resolvePostingUrl(trackerCell, ""));
  if (fromTracker) return fromTracker;
  const fromReport = postingUrl(typeof reportField === "string" ? reportField : "");
  if (fromReport) return fromReport;
  return postingUrl(resolvePostingUrl(applyLink, "")) || "";
}

const MAX_URL_LEN = 2048;

export function postingUrl(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s || s.length > MAX_URL_LEN) return null;
  if (/[\0\r\n]/.test(s)) return null;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (!u.hostname) return null;
  if (u.username || u.password) return null;
  return s;
}

export function unscoredInboxHref(url, evaluated) {
  if (evaluated) return null;
  return postingUrl(url);
}
