import { htmlToText } from "./_html-to-text.mjs";

const SIANTAR_ORIGIN = "https://karir.siantartop.co.id";
const SIANTAR_INDEX = `${SIANTAR_ORIGIN}/vacancy/index`;

function matchesHost(entry) {
  const raw = String(entry?.careers_url || entry?.api || "").trim();
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname.toLowerCase() === "karir.siantartop.co.id";
  } catch {
    return false;
  }
}

export default {
  id: "siantartop",

  detect(entry) {
    return matchesHost(entry) ? { url: SIANTAR_INDEX } : null;
  },

  async fetch(entry, ctx) {
    if (!matchesHost(entry) && entry?.provider !== "siantartop") {
      throw new Error("siantartop: invalid careers_url");
    }
    const html = await ctx.fetchText(SIANTAR_INDEX);
    const blocks = html.split('<div class="job-card').slice(1);
    const out = [];
    for (const block of blocks) {
      const titleMatch = block.match(/<div class="job-title">\s*([\s\S]*?)\s*<\/div>/i);
      const urlMatch = block.match(/href="(https:\/\/karir\.siantartop\.co\.id\/vacancy\/detail\/[^"]+)"/i);
      const locMatch = block.match(/<i class="lni lni-map-marker"><\/i>\s*([^<\n]+)/i);
      const title = titleMatch ? htmlToText(titleMatch[1]).trim() : "";
      const url = urlMatch ? urlMatch[1].trim() : "";
      if (!title || !url) continue;
      const location = locMatch ? htmlToText(locMatch[1]).trim() : "Sidoarjo, Indonesia";
      out.push({ title, url, location, postedAt: "" });
    }
    return out;
  },
};
