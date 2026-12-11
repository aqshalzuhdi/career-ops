
export function showPortalsSetup(missing, res) {
  if (res?.configured) return false;
  if (res?.available) return true;
  return missing;
}
