
export const SETUP_BANNER_KEY = "career-ops:setup-banner";

export function setupBannerDismissKey(missing) {
  const keys = Array.isArray(missing) ? missing.map((item) => String(item)) : [];
  return keys.slice().sort().join("\n");
}

export function bannerStaysDismissed(stored, missing) {
  if (typeof stored !== "string" || stored.length === 0) return false;
  return stored === setupBannerDismissKey(missing);
}

export function setupPaths(doctor) {
  const emptyYaml = (doctor.unpersonalized ?? [])
    .filter(entry => entry.reason === "has no settings (empty or only comments)")
    .map(entry => entry.path);
  return [...new Set([...doctor.missing, ...emptyYaml])];
}
