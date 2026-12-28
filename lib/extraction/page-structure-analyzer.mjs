/**
 * Deterministic HTML structure analyzer for PRD-TDD-CS-002 v3.0 (Phase 1).
 * Zero external dependencies; never executes scripts or bypasses access checks.
 */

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
  return decodeEntities(
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function getAttr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = re.exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? "").trim() : "";
}

export function extractPageMetadata(html) {
  const src = String(html || "");
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(src);
  const title = titleMatch ? stripTags(titleMatch[1]) : "";

  let metaDescription = "";
  let canonicalUrl = "";
  const htmlMatch = /<html\b[^>]*>/i.exec(src);
  const lang = htmlMatch ? getAttr(htmlMatch[0], "lang") : "";

  const metaRe = /<meta\b[^>]*>/gi;
  let m;
  while ((m = metaRe.exec(src)) !== null) {
    const tag = m[0];
    const name = getAttr(tag, "name").toLowerCase();
    const prop = getAttr(tag, "property").toLowerCase();
    if (!metaDescription && (name === "description" || prop === "og:description")) {
      metaDescription = getAttr(tag, "content");
    }
  }

  const linkRe = /<link\b[^>]*>/gi;
  while ((m = linkRe.exec(src)) !== null) {
    const tag = m[0];
    if (getAttr(tag, "rel").toLowerCase() === "canonical") {
      canonicalUrl = getAttr(tag, "href");
      break;
    }
  }

  return { title, metaDescription, canonicalUrl, lang };
}

export function detectAccessSignals(html, status = 200) {
  const text = stripTags(html).toLowerCase();
  const raw = String(html || "").toLowerCase();
  const challengeMarkers = [
    "cf-challenge",
    "__cf_chl_",
    "just a moment",
    "performing security verification",
    "captcha",
    "verify you are human",
    "attention required",
    "checking your browser",
    "datadome",
    "g-recaptcha",
    "hcaptcha",
  ];
  const loginMarkers = ["sign in to continue", "log in to view", "please log in", "type=\"password\""];

  const challengeDetected = challengeMarkers.some((k) => raw.includes(k) || text.includes(k));
  const loginRequired = loginMarkers.some((k) => raw.includes(k) || text.includes(k));
  const rateLimited = Number(status) === 429 || text.includes("too many requests");
  const accessDenied = Number(status) === 401 || Number(status) === 403 || text.includes("access denied");

  return {
    accessStatus: challengeDetected
      ? "challenge_detected"
      : rateLimited
        ? "rate_limited"
        : accessDenied
          ? "access_denied"
          : loginRequired
            ? "login_required"
            : "accessible",
    challengeDetected,
    loginRequired,
    rateLimited,
    accessDenied,
  };
}

function findRepeatedRegions(html, baseUrl) {
  const src = String(html || "").replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "");
  const blockRe = /<(article|li|div|section)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  const groups = new Map();

  let m;
  let scanned = 0;
  while ((m = blockRe.exec(src)) !== null && scanned < 400) {
    scanned += 1;
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    const inner = m[3];
    const cls = getAttr(`<${tag} ${attrs}>`, "class")
      .split(/\s+/)
      .filter((c) => c && /^[a-zA-Z0-9_-]{2,40}$/.test(c) && !/^(flex|grid|p-|px-|py-|m-|text-|bg-|border|rounded|w-|h-)/.test(c))
      .slice(0, 2);
    if (cls.length === 0) continue;

    const key = `${tag}.${cls.join(".")}`;
    const text = stripTags(inner);
    if (text.length < 10 || text.length > 1500) continue;
    const hrefMatch = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(inner);
    let href = hrefMatch ? decodeEntities(hrefMatch[1] ?? hrefMatch[2] ?? "").trim() : "";
    if (href && baseUrl) {
      try {
        href = new URL(href, baseUrl).toString();
      } catch {
        href = "";
      }
    }
    const headingMatch = /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(inner);
    const heading = headingMatch ? stripTags(headingMatch[1]) : "";

    if (!groups.has(key)) {
      groups.set(key, {
        selector: key,
        tag,
        count: 0,
        linkCount: 0,
        headingCount: 0,
        samples: [],
        sampleLinks: [],
        sampleHeadings: [],
      });
    }
    const g = groups.get(key);
    g.count += 1;
    if (href) {
      g.linkCount += 1;
      if (g.sampleLinks.length < 3) g.sampleLinks.push(href);
    }
    if (heading) {
      g.headingCount += 1;
      if (g.sampleHeadings.length < 3) g.sampleHeadings.push(heading);
    }
    if (g.samples.length < 3) g.samples.push(text.slice(0, 140));
  }

  const jobHintRe = /\b(job|career|position|role|opening|vacancy|loker|engineer|developer|designer|manager|analyst)\b/i;

  return Array.from(groups.values())
    .filter((g) => g.count >= 2)
    .map((g) => {
      let score = 0.25;
      if (g.count >= 3) score += 0.2;
      if (g.linkCount >= 2) score += 0.2;
      if (g.headingCount >= 2) score += 0.15;
      if (jobHintRe.test(g.selector) || g.samples.some((s) => jobHintRe.test(s))) score += 0.2;
      const confidence = Math.min(0.98, Number(score.toFixed(2)));
      return {
        suggestedSelector: g.selector,
        matchCount: g.count,
        candidateLinkCount: g.linkCount,
        sampleText: g.samples[0] || "",
        sampleValues: g.samples,
        sampleLinks: g.sampleLinks,
        sampleHeadings: g.sampleHeadings,
        confidence,
        confidenceLabel: confidence >= 0.75 ? "high" : confidence >= 0.5 ? "medium" : "low",
      };
    })
    .sort((a, b) => b.confidence - a.confidence || b.matchCount - a.matchCount)
    .slice(0, 8);
}

function detectCandidateFields(html, topRegion, baseUrl) {
  const candidates = [];
  if (topRegion) {
    if (topRegion.sampleHeadings.length > 0) {
      candidates.push({
        key: "title",
        label: "Job Title",
        selector: `${topRegion.suggestedSelector} h1, h2, h3, h4`,
        dataType: "string",
        sampleValues: topRegion.sampleHeadings,
        matchCount: topRegion.matchCount,
        confidence: topRegion.confidence,
        suggestedTarget: "title",
      });
    }
    if (topRegion.sampleLinks.length > 0) {
      candidates.push({
        key: "job_url",
        label: "Job URL",
        selector: `${topRegion.suggestedSelector} a[href]`,
        dataType: "url",
        sampleValues: topRegion.sampleLinks,
        matchCount: topRegion.candidateLinkCount,
        confidence: topRegion.confidence,
        suggestedTarget: "url",
      });
    }
  }

  const fieldPatterns = [
    { key: "location", label: "Location", target: "location", type: "string", re: /class="[^"]*(?:location|city|region|place)[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/gi },
    { key: "company", label: "Company", target: "company", type: "string", re: /class="[^"]*(?:company|employer|org)[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/gi },
    { key: "posted_at", label: "Published Date", target: "postedAt", type: "date", re: /<(?:time|span|div)[^>]*class="[^"]*(?:date|posted|time)[^"]*"[^>]*>([\s\S]*?)<\/(?:time|span|div)>/gi },
    { key: "salary", label: "Salary", target: "custom", type: "string", re: /class="[^"]*(?:salary|compensation|pay)[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/gi },
    { key: "description", label: "Description", target: "description", type: "string", re: /class="[^"]*(?:description|summary|details)[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/gi },
  ];

  for (const fp of fieldPatterns) {
    const samples = [];
    let count = 0;
    let match;
    while ((match = fp.re.exec(String(html || ""))) !== null && count < 25) {
      const txt = stripTags(match[1]);
      if (!txt) continue;
      count += 1;
      if (samples.length < 3 && !samples.includes(txt)) samples.push(txt.slice(0, 120));
    }
    if (count > 0) {
      candidates.push({
        key: fp.key,
        label: fp.label,
        selector: `[class*="${fp.key.split("_")[0]}"]`,
        dataType: fp.type,
        sampleValues: samples,
        matchCount: count,
        confidence: count >= 2 ? 0.72 : 0.48,
        suggestedTarget: fp.target,
      });
    }
  }

  return candidates;
}

export function classifyPage({ metadata, repeatedRegions, candidateFields, html }) {
  const text = stripTags(html).toLowerCase();
  const top = repeatedRegions[0];
  const evidence = [];

  if (top && top.matchCount >= 3 && top.confidence >= 0.6) {
    evidence.push(`Repeated container "${top.suggestedSelector}" matched ${top.matchCount} times with links/headings.`);
    return { pageType: "listing", confidence: Math.min(0.95, top.confidence), evidence };
  }

  const hasDetailSignals = /\b(responsibilities|qualifications|requirements|job description|about the role)\b/i.test(text);
  if (hasDetailSignals && candidateFields.some((f) => f.key === "description")) {
    evidence.push("Found job-detail headings and description container.");
    return { pageType: "detail", confidence: 0.78, evidence };
  }

  if (/\b(open positions|view jobs|view openings|browse roles|join our team|careers)\b/i.test(text)) {
    evidence.push("Found careers landing language without a strong repeated job-card list.");
    return { pageType: "landing", confidence: 0.72, evidence };
  }

  evidence.push("No strong listing or detail signals detected.");
  return { pageType: "unknown", confidence: 0.35, evidence };
}

export function analyzePageStructure(html, { baseUrl = "", httpStatus = 200 } = {}) {
  const metadata = extractPageMetadata(html);
  const access = detectAccessSignals(html, httpStatus);
  const candidateContainers = findRepeatedRegions(html, baseUrl);
  const candidateFields = detectCandidateFields(html, candidateContainers[0], baseUrl);
  const classification = classifyPage({ metadata, repeatedRegions: candidateContainers, candidateFields, html });

  return {
    metadata,
    access,
    classification,
    candidateContainers,
    candidateFields,
  };
}
