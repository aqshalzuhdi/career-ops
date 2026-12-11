
export const PREVIEW_PAGE_PX = 1056;

function pageBoxes(body) {
  if (!body || typeof body.querySelectorAll !== "function") return [];

  return [...body.querySelectorAll(".page")].filter(hasBox);
}

function placed(el) {
  const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
  const top = rect && Number.isFinite(rect.top) ? rect.top : 0;
  const height = Math.max(rect?.height || 0, el.scrollHeight || 0, el.offsetHeight || 0);
  return { top, bottom: top + height };
}

function isInvisible(el) {
  const getComputedStyle = el.ownerDocument?.defaultView?.getComputedStyle;
  if (typeof getComputedStyle !== "function") return false;
  try {
    return getComputedStyle(el)?.visibility === "hidden";
  } catch {
    return false;
  }
}

function hasBox(el) {
  if (!el) return false;
  const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
  const width = Math.max(rect && Number.isFinite(rect.width) ? rect.width : 0, el.offsetWidth || 0);
  const height = Math.max(rect && Number.isFinite(rect.height) ? rect.height : 0, el.offsetHeight || 0, el.scrollHeight || 0);
  if (!(width > 0 || height > 0)) return false;
  return !isInvisible(el);
}

function firstRendered(nodes) {
  if (!nodes || typeof nodes[Symbol.iterator] !== "function") return null;
  let best = null;
  let bestTop = Infinity;
  for (const el of nodes) {
    if (!el) continue;
    if (hasBox(el)) {
      const top = placed(el).top;
      if (top < bestTop) {
        best = el;
        bestTop = top;
      }
    }
    const nested = firstRendered(el.children);
    if (nested && placed(nested).top < bestTop) {
      best = nested;
      bestTop = placed(nested).top;
    }
  }
  return best;
}

function heightAfterPages(body, pages) {
  const kids = body.children;
  if (!kids || typeof kids[Symbol.iterator] !== "function") return 0;
  const pageBottom = pages.length > 0 ? Math.max(...pages.map((page) => placed(page).bottom)) : 0;
  let extra = 0;
  const pending = [...kids];
  for (let i = 0; i < pending.length; i++) {
    const el = pending[i];
    if (!el || pages.includes(el)) continue;
    const holdsPage = typeof el.contains === "function" && pages.some((page) => el.contains(page));
    if (holdsPage || !hasBox(el)) {
      if (el.children && typeof el.children[Symbol.iterator] === "function") pending.push(...el.children);
      if (!(holdsPage && hasBox(el))) continue;
    }

    const below = placed(el).bottom - pageBottom;
    if (below > extra) extra = below;
  }
  return extra;
}

function contentAbovePages(body, pages) {
  const kids = body.children;
  if (!kids || typeof kids[Symbol.iterator] !== "function" || pages.length === 0) return 0;
  const first = firstRendered(kids);
  if (!first) return 0;
  const above = Math.min(...pages.map((page) => placed(page).top)) - placed(first).top;
  return above > 0 ? above : 0;
}

export function contentHeightPx(doc) {
  const body = doc?.body;
  if (!body) return 0;

  const pages = pageBoxes(body);
  const extra = heightAfterPages(body, pages);
  const above = contentAbovePages(body, pages);
  if (pages.length > 1) {
    const boxes = pages.map(placed);
    const extent = Math.max(...boxes.map((b) => b.bottom)) - Math.min(...boxes.map((b) => b.top));
    const height = extent + extra + above;
    return height > 0 ? height : 0;
  }
  const page = pages[0] || (typeof body.querySelector === "function" ? body.querySelector(".page") : null);
  if (!page) {
    const childBottom = heightAfterPages(body, []);
    const height = childBottom > 0 ? childBottom : body.scrollHeight || body.offsetHeight || 0;
    return height > 0 ? height : 0;
  }

  const measured = placed(page);
  const height = measured.bottom - measured.top + extra + above;
  return height > 0 ? height : 0;
}

export function frameHeightAfterProbe(measured, current) {
  return measured > 0 ? measured : current;
}

export function frameHeightPx(doc) {
  const body = doc?.body;
  if (!body) return 0;
  const pages = pageBoxes(body);
  if (pages.length > 0) {
    const bottom = Math.max(...pages.map((page) => placed(page).bottom)) + heightAfterPages(body, pages);
    return bottom > 0 ? bottom : 0;
  }
  const childBottom = heightAfterPages(body, []);
  const height = childBottom > 0 ? childBottom : body.scrollHeight || body.offsetHeight || 0;
  return height > 0 ? height : 0;
}

export function previewPageCount(contentPx) {
  if (!contentPx || contentPx <= 0) return 1;
  return Math.max(1, Math.ceil(contentPx / PREVIEW_PAGE_PX));
}
