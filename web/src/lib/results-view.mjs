

export const FIT_BANDS = ["strong", "related", "weak"];

export const SORT_KEYS = ["fresh", "title", "company", "fit"];

export const SORT_LABELS = { fresh: "Fresh", title: "Title", company: "Company", fit: "Fit" };

export const DEFAULT_SORT = Object.freeze([Object.freeze({ key: "fresh", dir: "desc" })]);

const DEFAULT_DIR = { fresh: "desc", title: "asc", company: "asc", fit: "desc" };

const DIR_LABELS = {
  fresh: { desc: "Newest first", asc: "Oldest first" },
  title: { asc: "A–Z", desc: "Z–A" },
  company: { asc: "A–Z", desc: "Z–A" },
  fit: { desc: "Strongest first", asc: "Weakest first" },
};

const FIT_VALUE = { strong: 3, related: 2, weak: 1 };

export function dirLabel(key, dir) {
  return DIR_LABELS[key]?.[dir] ?? dir;
}

export function countBands(offers) {
  const counts = { strong: 0, related: 0, weak: 0 };
  for (const o of offers) {
    const band = o.fit?.band;
    if (band && band in counts) counts[band] += 1;
  }
  return counts;
}

export function availableSortKeys(offers) {
  const hasFit = offers.some((o) => o.fit && o.fit.band in FIT_VALUE);
  return hasFit ? [...SORT_KEYS] : SORT_KEYS.filter((k) => k !== "fit");
}

export function normalizeSort(spec, available = SORT_KEYS) {
  const seen = new Set();
  
  const out = [];
  for (const s of Array.isArray(spec) ? spec : []) {
    if (!s || !available.includes(s.key) || seen.has(s.key)) continue;
    seen.add(s.key);
    out.push({ key: s.key, dir: s.dir === "asc" || s.dir === "desc" ? s.dir : DEFAULT_DIR[s.key] });
  }
  return out.length ? out : DEFAULT_SORT.map((s) => ({ ...s }));
}

export function toggleSortKey(spec, key) {
  const cur = normalizeSort(spec);
  if (!SORT_KEYS.includes(key)) return cur;
  if (cur.some((s) => s.key === key)) return cur.length === 1 ? cur : cur.filter((s) => s.key !== key);
  return [...cur, { key, dir: DEFAULT_DIR[key] }];
}

export function flipSortDir(spec, key) {
  return normalizeSort(spec).map((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : s));
}

export function sortSummary(spec) {
  return normalizeSort(spec)
    .map((s) => `${SORT_LABELS[s.key]} ${s.dir === "asc" ? "↑" : "↓"}`)
    .join(" › ");
}

export function toggleBand(hidden, band) {
  const next = new Set(hidden);
  if (next.has(band)) next.delete(band);
  else next.add(band);
  return next;
}

function sortValue(key, o) {
  switch (key) {
    case "fresh":
      return o.postedAt || undefined;
    case "title":
      return o.title || undefined;
    case "company":
      return o.company || undefined;
    case "fit":
      return o.fit ? FIT_VALUE[o.fit.band] : undefined;
    default:
      return undefined;
  }
}

function compareBy(key, dir, a, b) {
  const va = sortValue(key, a);
  const vb = sortValue(key, b);
  if (va === undefined && vb === undefined) return 0;
  if (va === undefined) return 1;
  if (vb === undefined) return -1;
  const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
  return dir === "desc" ? -c : c;
}

export function applyResultsView(offers, { query = "", hiddenBands = new Set(), sort = [...DEFAULT_SORT] } = {}) {
  const needle = String(query).trim().toLowerCase();
  const spec = normalizeSort(sort);
  return offers
    .filter((o) => {
      if (needle && !(String(o.title ?? "").toLowerCase().includes(needle) || String(o.company ?? "").toLowerCase().includes(needle))) {
        return false;
      }
      return !(o.fit && hiddenBands.has(o.fit.band));
    })
    .map((o, i) => [o, i])
    .sort(([a, ai], [b, bi]) => {
      for (const { key, dir } of spec) {
        const d = compareBy(key, dir, a, b);
        if (d) return d;
      }
      return ai - bi;
    })
    .map(([o]) => o);
}
