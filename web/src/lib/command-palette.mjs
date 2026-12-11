import { companyPresentation, companySearchText } from "./company-presentation.mjs";

export function paletteItems(pages, applications) {
  return [
    ...pages.map(({ href, label }) => ({
      id: `page:${href}`,
      kind:  ("page"),
      label,
      detail: "",
      tag: "Page",
      href,
      search: label.toLowerCase(),
    })),
    ...applications.map((app) => ({
      id: `application:${app.n}`,
      kind:  ("application"),
      label: companyPresentation(app).label,
      detail: [app.role, app.status, app.score].filter(Boolean).join(" · "),
      tag: `#${app.n}`,
      href: `/pipeline/${encodeURIComponent(app.n)}`,
      search: `${companySearchText(app)} #${app.n} ${app.n} ${app.status ?? ""}`.toLowerCase(),
    })),
  ];
}

export function rankPalette(items, query, limit) {
  const q = query.trim().toLowerCase();
  if (!q) return items.filter((item) => item.kind === "page").slice(0, limit);
  const tokens = q.split(/\s+/);
  
  const rank = (item) => {
    const label = item.label.toLowerCase();
    const tier = label.startsWith(q) ? 0 : label.split(/\s+/).some((word) => word.startsWith(tokens[0])) ? 1 : 2;
    return tier * 2 + (item.kind === "page" ? 0 : 1);
  };
  return items
    .filter((item) => tokens.every((token) => item.search.includes(token)))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, limit);
}
