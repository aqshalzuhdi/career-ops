import { pipelineTab } from "./pipeline-navigation.mjs";

export const VIEW_LIMIT = 8;
export const SCORE_FLOORS = [3.5, 4, 4.2];
export const PIPELINE_SORT_KEYS = ["tracker", "company", "role", "score", "status", "date", "applied", "posted", "reposted"];

export function normalizeView(input) {
  if (!input || typeof input !== "object") return null;
  const raw =  (input);
  if (typeof raw.name !== "string") return null;
  const name = raw.name.trim();
  if (!name || name.length > 40) return null;
  let min = null;
  if (raw.min != null && raw.min !== "") {
    if (typeof raw.min !== "number" && typeof raw.min !== "string") return null;
    if (typeof raw.min === "string" && raw.min.trim() === "") return null;
    min = typeof raw.min === "number" ? raw.min : Number(raw.min);
    if (!Number.isFinite(min)) return null;
  }
  const sort = typeof raw.sort === "string" && PIPELINE_SORT_KEYS.includes(raw.sort) ? raw.sort : "score";
  return {
    name,
    tab: pipelineTab(typeof raw.tab === "string" ? raw.tab : undefined),
    q: typeof raw.q === "string" ? raw.q : "",
    min,
    sort,
    dir: raw.dir === 1 || raw.dir === "1" ? 1 : -1,
  };
}

export function parseViews(raw) {
  if (typeof raw !== "string" || raw === "") return [];
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out = [];
  for (const item of data) {
    const view = normalizeView(item);
    if (!view || out.some((existing) => existing.name === view.name)) continue;
    out.push(view);
    if (out.length === VIEW_LIMIT) break;
  }
  return out;
}

export function upsertView(views, input) {
  const view = normalizeView(input);
  if (!view) return views;
  const exists = views.some((item) => item.name === view.name);
  const rest = views.filter((item) => item.name !== view.name);
  if (!exists && rest.length >= VIEW_LIMIT) return views;
  return [...rest, view];
}

export function removeView(views, name) {
  return views.filter((view) => view.name !== name);
}

export function savedViewPayload(action, views) {
  if (action !== "save" && action !== "remove") return null;
  return JSON.stringify(Array.isArray(views) ? views : []);
}

export function viewsForMutation(memory, stored, keepUnstored, omitted = [], pending = null) {
  const disk = Array.isArray(stored) ? stored.slice(0, VIEW_LIMIT) : [];
  if (!keepUnstored) return disk;
  const skip = new Set(Array.isArray(omitted) ? omitted : []);
  if (pending == null) {
    const names = new Set(memory.map((view) => view.name));
    const merged = memory.slice(0, VIEW_LIMIT);
    for (const view of disk) {
      if (merged.length === VIEW_LIMIT) break;
      if (names.has(view.name) || skip.has(view.name)) continue;
      merged.push(view);
    }
    return merged;
  }
  const pendingNames = new Set(Array.isArray(pending) ? pending : []);
  const memoryByName = new Map();
  for (const view of Array.isArray(memory) ? memory : []) {
    if (view && typeof view.name === "string" && !memoryByName.has(view.name)) memoryByName.set(view.name, view);
  }
  const merged = [];
  const seen = new Set();
  const take = (view) => {
    if (!view || typeof view.name !== "string") return;
    if (merged.length === VIEW_LIMIT || seen.has(view.name) || skip.has(view.name)) return;
    seen.add(view.name);
    merged.push(view);
  };
  for (const view of disk) {
    const local = pendingNames.has(view.name) ? memoryByName.get(view.name) : null;
    take(local || view);
  }
  for (const view of memoryByName.values()) {
    if (pendingNames.has(view.name)) take(view);
  }
  return merged;
}

export function keepsStoredNames(payload, stored, allow = []) {
  const names = new Set();
  for (const view of Array.isArray(payload) ? payload : []) {
    if (view && typeof view.name === "string") names.add(view.name);
  }
  const skip = new Set(Array.isArray(allow) ? allow : []);
  const disk = Array.isArray(stored) ? stored.slice(0, VIEW_LIMIT) : [];
  for (const view of disk) {
    if (!view || typeof view.name !== "string" || skip.has(view.name)) continue;
    if (!names.has(view.name)) return false;
  }
  return true;
}

export function keepsPendingNames(payload, pending, allow = []) {
  const names = new Set();
  for (const view of Array.isArray(payload) ? payload : []) {
    if (view && typeof view.name === "string") names.add(view.name);
  }
  const skip = new Set(Array.isArray(allow) ? allow : []);
  for (const name of Array.isArray(pending) ? pending : []) {
    if (typeof name !== "string" || skip.has(name)) continue;
    if (!names.has(name)) return false;
  }
  return true;
}

export function omissionAfterAttempt(omitted, name, accepted) {
  const names = Array.isArray(omitted) ? omitted : [];
  if (!accepted) return names.slice();
  return names.filter((item) => item !== name);
}

export function viewUpdates(view) {
  return {
    tab: view.tab === "INBOX" ? null : view.tab,
    q: view.q ? view.q : null,
    min: view.min,
    sort: view.sort,
    dir: view.dir,
  };
}
