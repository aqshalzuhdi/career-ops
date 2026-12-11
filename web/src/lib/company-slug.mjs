
export function companySlug(company) {
  const c = (company ?? "").trim();
  if (!c) return null;

  const folded = c.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const slug = (folded.toLowerCase().match(/[a-z0-9]+/g) ?? []).join("-");
  if (!slug) return null;
  const legacy = (c.toLowerCase().match(/[a-z0-9]+/g) ?? []).join("-");

  const usable = legacy && legacy !== slug && legacy !== "cv" && legacy !== "cover";
  const keys = usable ? [slug, legacy] : [slug];
  return { slug, first: slug.split("-")[0], legacy: legacy || slug, keys };
}
