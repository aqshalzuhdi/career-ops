import { htmlToText } from "./_html-to-text.mjs";

const INDOFOOD_ORIGIN = "https://career.indofood.com";
const INDOFOOD_API = `${INDOFOOD_ORIGIN}/default.aspx/OnGetAdvFilter`;

function matchesHost(entry) {
  const raw = String(entry?.careers_url || entry?.api || "").trim();
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname.toLowerCase() === "career.indofood.com";
  } catch {
    return false;
  }
}

export default {
  id: "indofood",

  detect(entry) {
    return matchesHost(entry) ? { url: INDOFOOD_API } : null;
  },

  async fetch(entry, ctx) {
    if (!matchesHost(entry) && entry?.provider !== "indofood") {
      throw new Error("indofood: invalid careers_url");
    }
    const json = await ctx.fetchJson(INDOFOOD_API, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        advFilter: {
          NeedJobList: "Y",
          RefreshCE: "N",
          SearchKeyword: "",
          CheckedAdvFilterEduLevel: [],
          CheckedAdvFilterFunction: [],
          CheckedAdvFilterExpLevel: [],
          CheckedAdvFilterCity: [],
          pageNumber: 1,
          PageSize: 1000,
          BindFuncANDJOB: false,
          SortedBy: "1",
          Lang: "ID",
        },
      }),
    });
    const parts = String(json?.d || "").split("[space2]");
    if (parts.length < 2) return [];
    const data = JSON.parse(parts[1] || "{}");
    const rows = Array.isArray(data?.ListAdvFilterJob) ? data.ListAdvFilterJob : [];
    return rows
      .map((item) => {
        const baseTitle = String(item?.JobPositionName || item?.JobName || "").trim();
        if (!baseTitle) return null;
        const division = String(item?.JobDivisionName || "").trim();
        const title = division ? `${baseTitle} (${division})` : baseTitle;
        const jobId = item?.JobID ?? item?.JobCode ?? "";
        const url = jobId ? `${INDOFOOD_ORIGIN}/vacancy_detail.aspx?id=${encodeURIComponent(String(jobId))}` : `${INDOFOOD_ORIGIN}/vacancy.aspx`;
        const city = String(item?.CityList || item?.CityName || "").trim();
        const prov = String(item?.PropinsiList || item?.PropinsiName || "").trim();
        const locParts = [city, prov].filter((x) => x && x.toLowerCase() !== "all");
        const location = locParts.length ? locParts.join(", ") : String(item?.JobLocation || "Indonesia").trim();
        const description = htmlToText([item?.JobDesc2 || item?.JobDesc || "", item?.JobReq2 || item?.JobReq || ""].join("\n"));
        return { title, url, location, postedAt: "", description };
      })
      .filter(Boolean);
  },
};
