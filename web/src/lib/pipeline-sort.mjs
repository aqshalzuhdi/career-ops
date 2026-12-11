
export function compareTrackerNumbers(a, b) {
  return Number(a?.n) - Number(b?.n);
}

export const DEFAULT_SORT = { key: "score", dir: -1 };

export function resolveSort(sortParam, dirParam, keys) {
  if (sortParam == null) {
    return { key: DEFAULT_SORT.key, dir: dirParam === "1" ? 1 : -1 };
  }
  return { key: keys.includes(sortParam) ? sortParam : "score", dir: dirParam === "1" ? 1 : -1 };
}

export function isReposted(row) {
  const reposted = row?.repostedAt;
  if (!reposted) return false;
  return !row.postedAt || reposted > row.postedAt;
}
