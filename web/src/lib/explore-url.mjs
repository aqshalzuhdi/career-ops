
export function settledExploreUrl(pathname, qs) {
  if (pathname !== "/explore" && pathname !== "/explore/") return null;
  return `/explore${qs ? `?${qs}` : ""}`;
}
