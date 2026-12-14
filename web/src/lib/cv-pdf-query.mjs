/**
 * @param {{ get(name: string): string | null }} searchParams
 * @returns {{ n: string, company: string, application: string, kind: "cv" | "cover" }}
 */
export function cvPdfSelectors(searchParams) {
  const rawKind = (searchParams.get("kind") ?? "").trim();
  const rawType = (searchParams.get("type") ?? "").trim();
  const kind = rawKind === "cover" || (!rawKind && rawType === "cover-letter") ? "cover" : "cv";
  return {
    n: (searchParams.get("n") ?? "").trim(),
    company: (searchParams.get("company") ?? "").trim(),
    application: (searchParams.get("application") ?? "").trim(),
    kit: (searchParams.get("kit") ?? "").trim(),
    kind,
  };
}

export function pdfDownloadHref(viewHref) {
  return `${viewHref}${viewHref.includes("?") ? "&" : "?"}download=1`;
}

export function pdfRevealHref(viewHref) {
  const q = viewHref.indexOf("?");
  const pathname = q === -1 ? viewHref : viewHref.slice(0, q);
  const query = q === -1 ? "" : viewHref.slice(q);
  return `${pathname.replace(/\/api\/cv-pdf$/, "/api/cv-reveal")}${query}`;
}
