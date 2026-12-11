

export const LIST_SEARCH_DEBOUNCE_MS = 300;

export function isSearchOnlyWrite(updates) {
  const keys = Object.keys(updates);
  return keys.length > 0 && keys.every((key) => key === "q");
}

export function shouldCancelSearchDebounce(updates, committed) {
  return Boolean(committed) && !isSearchOnlyWrite(updates);
}

export function searchQueuedByNavigation(updates, live) {
  if (Object.prototype.hasOwnProperty.call(updates, "q")) {
    const value = updates.q;
    return value == null || value === "" ? "" : String(value);
  }
  return live ?? "";
}

export function noteNavigation(expected, updates, live) {
  const outgoing = searchQueuedByNavigation(updates, live);
  if (expected[expected.length - 1] === outgoing) return expected;
  return [...expected, outgoing];
}

export function rememberNavigation(expected, updates, live, committed) {
  if (!committed) return expected;
  return noteNavigation(expected, updates, live);
}

export function nextSearchWrite({ local, url, urlChanged, expected = [], cancelled = [] }) {
  const inFlight = expected.slice();
  let dropped = cancelled.slice();
  const hold = { adopt: false, write: null, immediate: false, expected: inFlight, cancelled: dropped };

  if (!urlChanged) {
    if (local !== url && inFlight[inFlight.length - 1] !== local) {
      return { ...hold, write: local };
    }
    return hold;
  }

  const idx = inFlight.lastIndexOf(url);
  if (idx === inFlight.length - 1 && idx !== -1) {
    dropped = dropped.filter((item) => item !== url);
    const settled = { ...hold, expected: [], cancelled: dropped };
    if (local === url) return settled;
    return { ...settled, write: local };
  }
  if (idx !== -1) {
    return {
      ...hold,
      write: local === url ? null : local,
      expected: inFlight.slice(idx + 1),
    };
  }
  if (dropped.includes(url)) {
    if (local === url) {
      return { ...hold, cancelled: dropped.filter((item) => item !== url) };
    }
    return { ...hold, write: local, immediate: true };
  }

  for (const item of inFlight) {
    if (!dropped.includes(item)) dropped.push(item);
  }
  return { adopt: local !== url, write: null, immediate: false, expected: [], cancelled: dropped };
}

export function queryWithLiveSearch(current, updates, live) {
  const sp = new URLSearchParams(current);
  const patch = { ...updates };
  if (!Object.prototype.hasOwnProperty.call(updates, "q")) {
    patch.q = live ? live : null;
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value == null || value === "") sp.delete(key);
    else sp.set(key, String(value));
  }
  return sp.toString();
}
