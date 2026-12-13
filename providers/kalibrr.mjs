import { htmlToText } from "./_html-to-text.mjs";

const KALIBRR_ORIGIN = "https://www.kalibrr.com";
const KALIBRR_SEARCH = `${KALIBRR_ORIGIN}/kjs/job_board/search`;

function parseKalibrrEntry(entry) {
  const raw = String(entry?.careers_url || entry?.api || "").trim();
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return null;
    const host = u.hostname.toLowerCase();
    if (host !== "kalibrr.com" && host !== "www.kalibrr.com") return null;
    const m = u.pathname.match(/^\/c\/([^/]+)/i);
    return { companyCode: m ? m[1] : "" };
  } catch {
    return null;
  }
}

export default {
  id: "kalibrr",

  detect(entry) {
    const parsed = parseKalibrrEntry(entry);
    return parsed ? { url: KALIBRR_SEARCH } : null;
  },

  async fetch(entry, ctx) {
    const parsed = parseKalibrrEntry(entry);
    if (!parsed && entry?.provider !== "kalibrr") {
      throw new Error("kalibrr: invalid careers_url");
    }
    const url = new URL(KALIBRR_SEARCH);
    url.searchParams.set("limit", "100");
    url.searchParams.set("offset", "0");
    url.searchParams.set("country", "Indonesia");
    if (parsed?.companyCode) {
      url.searchParams.set("company", parsed.companyCode);
    }

    const json = await ctx.fetchJson(url.href);
    const rows = Array.isArray(json?.jobs) ? json.jobs : [];
    return rows
      .map((item) => {
        const title = String(item?.name || "").trim();
        const id = item?.id;
        if (!title || !id) return null;
        const companyCode = String(item?.company_info?.code || parsed?.companyCode || "job").trim();
        const slug = String(item?.slug || "job").trim();
        const jobUrl = `${KALIBRR_ORIGIN}/c/${encodeURIComponent(companyCode)}/jobs/${encodeURIComponent(String(id))}/${encodeURIComponent(slug)}`;
        const gl = item?.google_location || {};
        const locParts = [gl.city, gl.region, gl.country].filter(Boolean);
        let location = locParts.length ? locParts.join(", ") : "Indonesia";
        if (item?.is_work_from_home) location = `${location} (Remote)`;
        const companyName = String(item?.company_name || "").trim();
        const fullTitle = companyName ? `${title} - ${companyName}` : title;
        const postedAt = typeof item?.activation_date === "string" ? item.activation_date.slice(0, 10) : "";
        const description = htmlToText(String(item?.description || ""));
        return { title: fullTitle, url: jobUrl, location, postedAt, description };
      })
      .filter(Boolean);
  },
};
