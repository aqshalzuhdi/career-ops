const AHM_ORIGIN = "https://recruitment.astra-honda.com";
const AHM_API = `${AHM_ORIGIN}/ahmhrdsh000-rec/api/hr/dsh042/get-vacancy`;

function matchesHost(entry) {
  const raw = String(entry?.careers_url || entry?.api || "").trim();
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname.toLowerCase() === "recruitment.astra-honda.com";
  } catch {
    return false;
  }
}

export default {
  id: "ahm",

  detect(entry) {
    return matchesHost(entry) ? { url: AHM_API } : null;
  },

  async fetch(entry, ctx) {
    if (!matchesHost(entry) && entry?.provider !== "ahm") {
      throw new Error("ahm: invalid careers_url");
    }
    const json = await ctx.fetchJson(AHM_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ offset: 0, limit: 50, order: "asc", sort: "id", search: {} }),
    });
    const rows = Array.isArray(json?.data) ? json.data : [];
    return rows
      .map((item) => {
        const title = String(item?.title || item?.jobTitle || item?.positionName || item?.name || "").trim();
        if (!title) return null;
        const id = item?.id ?? item?.vacancyId ?? "";
        const url = String(item?.url || (id ? `${AHM_ORIGIN}/vacancies.htm?id=${encodeURIComponent(String(id))}` : `${AHM_ORIGIN}/vacancies.htm`));
        const location = String(item?.location || item?.city || "Indonesia").trim();
        const postedAt = typeof item?.createdAt === "string" ? item.createdAt.slice(0, 10) : "";
        return { title, url, location, postedAt };
      })
      .filter(Boolean);
  },
};
