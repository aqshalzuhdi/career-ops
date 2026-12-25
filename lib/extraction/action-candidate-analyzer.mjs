/**
 * Read-only action candidate discovery & safety classification (PRD-TDD-CS-002 v3.0).
 */

import crypto from "node:crypto";

function decodeEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(html) {
  return decodeEntities(String(html || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function getAttr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = re.exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? "").trim() : "";
}

const BLOCKED_RE = /\b(apply|submit|delete|remove|purchase|buy|checkout|logout|sign\s*out|log\s*out|sign\s*in|log\s*in|register|create\s*account)\b/i;
const PAGINATION_RE = /\b(next|prev|previous|page\s*\d+|older|newer)\b/i;
const LOAD_MORE_RE = /\b(load\s*more|show\s*more|view\s*more|see\s*more)\b/i;
const NAV_JOB_RE = /\b(open\s*positions|view\s*openings|view\s*jobs|see\s*jobs|browse\s*jobs|careers|jobs|roles|vacancies|openings|lowongan)\b/i;

function makeActionId(kind, label, target) {
  return "act_" + crypto.createHash("sha256").update(`${kind}|${label}|${target}`).digest("hex").slice(0, 12);
}

export function discoverActionCandidates(html, { baseUrl = "" } = {}) {
  const src = String(html || "").replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "");
  let baseOrigin = "";
  try {
    baseOrigin = baseUrl ? new URL(baseUrl).origin : "";
  } catch {
    baseOrigin = "";
  }

  const actions = [];
  const seen = new Set();

  // Anchors
  const aRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = aRe.exec(src)) !== null && actions.length < 60) {
    const tag = `<a ${m[1]}>`;
    const hrefRaw = getAttr(tag, "href");
    const label = stripTags(m[2]) || getAttr(tag, "aria-label") || "";
    if (!label && !hrefRaw) continue;
    if (!hrefRaw || hrefRaw.startsWith("javascript:") || hrefRaw.startsWith("mailto:") || hrefRaw.startsWith("tel:")) continue;

    let absHref = hrefRaw;
    let targetOrigin = "";
    try {
      const u = new URL(hrefRaw, baseUrl || undefined);
      if (!["http:", "https:"].includes(u.protocol)) continue;
      absHref = u.toString();
      targetOrigin = u.origin;
    } catch {
      continue;
    }

    const dedup = `link|${label}|${absHref}`;
    if (seen.has(dedup)) continue;
    seen.add(dedup);

    const sameOrigin = !baseOrigin || targetOrigin === baseOrigin;
    let category = "navigation";
    let classification = sameOrigin ? "safe_navigation" : "requires_review";
    let reason = sameOrigin ? "Same-origin navigation link." : "Cross-origin link requires explicit confirmation.";
    let confidence = NAV_JOB_RE.test(label) ? 0.9 : 0.65;

    if (BLOCKED_RE.test(label)) {
      category = "destructive_or_external";
      classification = "blocked";
      reason = "Blocked action keyword (apply/auth/submit/destructive).";
      confidence = 0.92;
    } else if (PAGINATION_RE.test(label)) {
      category = "pagination";
      classification = sameOrigin ? "safe_navigation" : "requires_review";
      reason = "Likely advances or navigates listing pagination.";
      confidence = 0.85;
    } else if (LOAD_MORE_RE.test(label)) {
      category = "load_more";
      classification = "safe_disclosure";
      reason = "Likely reveals additional records.";
      confidence = 0.82;
    }

    actions.push({
      actionId: makeActionId("link", label, absHref),
      kind: category === "pagination" ? "pagination" : category === "load_more" ? "load_more" : "link",
      category,
      label: label || absHref,
      role: "link",
      href: absHref,
      targetOrigin,
      sameOrigin,
      locator: {
        role: "link",
        name: label || undefined,
        css: `a[href="${hrefRaw.replace(/"/g, '\\"')}"]`,
      },
      classification,
      reason,
      confidence,
    });
  }

  // Buttons
  const bRe = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
  while ((m = bRe.exec(src)) !== null && actions.length < 100) {
    const tag = `<button ${m[1]}>`;
    const typeAttr = getAttr(tag, "type").toLowerCase();
    const roleAttr = getAttr(tag, "role").toLowerCase();
    const label = stripTags(m[2]) || getAttr(tag, "aria-label") || "";
    if (!label) continue;

    const dedup = `button|${label}|${typeAttr}`;
    if (seen.has(dedup)) continue;
    seen.add(dedup);

    let category = "unknown";
    let classification = "requires_review";
    let reason = "Button without explicit destination requires review.";
    let confidence = 0.5;

    if (typeAttr === "submit") {
      category = "form_submit";
      classification = "blocked";
      reason = "Form submission buttons are blocked in MVP.";
      confidence = 0.95;
    } else if (BLOCKED_RE.test(label)) {
      category = "destructive_or_external";
      classification = "blocked";
      reason = "Blocked action keyword (apply/auth/submit/destructive).";
      confidence = 0.92;
    } else if (LOAD_MORE_RE.test(label)) {
      category = "load_more";
      classification = "safe_disclosure";
      reason = "Likely loads additional job items in place.";
      confidence = 0.85;
    } else if (PAGINATION_RE.test(label)) {
      category = "pagination";
      classification = "safe_navigation";
      reason = "Likely changes the current listing page.";
      confidence = 0.82;
    } else if (roleAttr === "tab") {
      category = "tab";
      classification = "safe_disclosure";
      reason = "Switches visible tab panel.";
      confidence = 0.78;
    } else if (NAV_JOB_RE.test(label)) {
      category = "navigation";
      classification = "requires_review";
      reason = "Potential job-listing navigation control.";
      confidence = 0.7;
    }

    actions.push({
      actionId: makeActionId("button", label, typeAttr),
      kind: category === "form_submit" ? "form_submit" : category === "tab" ? "tab" : category === "load_more" ? "load_more" : category === "pagination" ? "pagination" : "button",
      category,
      label,
      role: roleAttr || "button",
      locator: {
        role: roleAttr || "button",
        name: label,
      },
      classification,
      reason,
      confidence,
    });
  }

  return actions.sort((a, b) => b.confidence - a.confidence);
}
