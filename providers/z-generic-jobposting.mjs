import { htmlToText } from "./_html-to-text.mjs";
import { runSchemaExtraction } from "../lib/extraction/extraction-runner.mjs";

function validHttpUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u;
  } catch {
    return null;
  }
}

function collectJobPostings(node, out) {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) collectJobPostings(item, out);
    return;
  }
  if (typeof node !== "object") return;
  const typeVal = node["@type"];
  const isJob =
    typeVal === "JobPosting" ||
    (Array.isArray(typeVal) && typeVal.includes("JobPosting"));
  if (isJob) out.push(node);
  if (Array.isArray(node["@graph"])) collectJobPostings(node["@graph"], out);
}

function extractLocationFromLd(loc) {
  if (!loc) return "";
  if (typeof loc === "string") return loc.trim();
  if (Array.isArray(loc)) {
    return loc.map(extractLocationFromLd).filter(Boolean).join(" | ");
  }
  if (typeof loc === "object") {
    const addr = loc.address;
    if (typeof addr === "string") return addr.trim();
    if (addr && typeof addr === "object") {
      return [addr.addressLocality, addr.addressRegion, addr.addressCountry]
        .filter(Boolean)
        .join(", ");
    }
    if (loc.name) return String(loc.name).trim();
  }
  return "";
}

function resolveHref(href, baseUrl) {
  try {
    return new URL(href, baseUrl).href;
  } catch {
    return "";
  }
}

function extractHeuristicLinks(html, baseUrl) {
  const seen = new Set();
  const out = [];
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const href = m[1].trim();
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("javascript:")) {
      continue;
    }
    const text = htmlToText(m[2]).replace(/\s+/g, " ").trim();
    if (text.length < 4 || text.length > 120) continue;
    if (/login|register|daftar|masuk|privacy|terms|cookie|faq|contact|about|instagram|linkedin|facebook|twitter|youtube/i.test(href + " " + text)) {
      continue;
    }
    const looksLikeJobUrl = /\/(job|jobs|vacancy|vacancies|lowongan|career|careers|karir|position|opening|detail)\b/i.test(href);
    if (!looksLikeJobUrl) continue;
    const abs = resolveHref(href, baseUrl);
    if (!abs || abs === baseUrl || seen.has(abs)) continue;
    seen.add(abs);
    out.push({ title: text, url: abs, location: "Indonesia", postedAt: "" });
    if (out.length >= 60) break;
  }
  return out;
}

async function extractWithGemini(html, baseUrl, apiKey) {
  if (!apiKey) return [];
  const cleanText = htmlToText(html).replace(/\s+/g, " ").slice(0, 12000);
  if (cleanText.length < 100) return [];
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = [
    `Extract job openings from this careers page (${baseUrl}).`,
    `Return ONLY a JSON array of objects with keys: "title", "url", "location".`,
    `If no job openings exist, return [].`,
    `Page text:\n${cleanText}`,
  ].join("\n\n");
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1 },
      }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const match = raw.match(/\[[\s\S]*\]/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        const title = String(item?.title || "").trim();
        const url = resolveHref(String(item?.url || baseUrl), baseUrl) || baseUrl;
        if (!title) return null;
        return {
          title,
          url,
          location: String(item?.location || "Indonesia").trim(),
          postedAt: "",
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

export default {
  id: "generic-web",

  detect(entry) {
    const u = validHttpUrl(entry?.careers_url || entry?.api);
    return u ? { url: u.href } : null;
  },

  async fetch(entry, ctx) {
    const u = validHttpUrl(entry?.careers_url || entry?.api);
    if (!u) throw new Error("generic-web: invalid careers_url");

    if (entry?.extraction && entry.extraction.mode === "schema") {
      return await runSchemaExtraction(entry, ctx);
    }

    const html = await ctx.fetchText(u.href);
    const ldScripts = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
    const postings = [];
    for (const s of ldScripts) {
      try {
        const parsed = JSON.parse(s[1].trim());
        collectJobPostings(parsed, postings);
      } catch {
        
      }
    }

    if (postings.length > 0) {
      return postings
        .map((p) => {
          const title = String(p?.title || "").trim();
          const url = resolveHref(String(p?.url || p?.["@id"] || u.href), u.href) || u.href;
          if (!title) return null;
          const location = extractLocationFromLd(p?.jobLocation) || "Indonesia";
          const postedAt = typeof p?.datePosted === "string" ? p.datePosted.slice(0, 10) : "";
          const description = htmlToText(String(p?.description || ""));
          return { title, url, location, postedAt, description };
        })
        .filter(Boolean);
    }

    const heuristic = extractHeuristicLinks(html, u.href);
    if (heuristic.length > 0) return heuristic;

    const apiKey = String(ctx?.geminiApiKey || process.env.GEMINI_API_KEY || "").trim();
    if (apiKey) {
      return await extractWithGemini(html, u.href, apiKey);
    }

    return [];
  },
};
