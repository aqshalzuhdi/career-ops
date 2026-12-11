import { pipelineQuery } from "./pipeline-navigation.mjs";

export function returnsToPrevious(href, currentHref, previousHref) {
  if (!previousHref) return false;
  const current = new URL(currentHref);
  const target = new URL(href, current);
  const previous = new URL(previousHref);
  if (previous.origin !== current.origin || target.origin !== current.origin) return false;
  if (previous.pathname !== target.pathname) return false;
  target.searchParams.sort();
  previous.searchParams.sort();
  return target.searchParams.toString() === previous.searchParams.toString();
}

export function previousMatchIndex(href, currentHref, currentIndex, entries) {
  if (!Number.isInteger(currentIndex)) return -1;
  for (let i = currentIndex - 1; i >= 0; i--) {
    if (returnsToPrevious(href, currentHref, entries[i]?.url)) return i;
  }
  return -1;
}

export function listEntrySync(pathname, currentSearch, typed) {
  const next = pipelineQuery(currentSearch, typed);
  if (next === currentSearch) return "";
  return `${pathname}${next ? `?${next}` : ""}`;
}
