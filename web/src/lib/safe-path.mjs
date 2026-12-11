
import fs from "node:fs";
import path from "node:path";

export function resolveInside(base, rel) {
  const root = path.resolve(base);
  const full = path.resolve(root, rel);
  return full.startsWith(root + path.sep) ? full : null;
}

export function realInside(base, rel) {
  const full = resolveInside(base, rel);
  if (!full) return null;
  try {
    return resolveInside(fs.realpathSync(base), fs.realpathSync(full));
  } catch {
    return null;
  }
}
