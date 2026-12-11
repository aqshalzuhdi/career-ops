import fs from "node:fs";
import path from "node:path";
import { resolveCodeRoot } from "./code-root.mjs";

function rawTrackerPath(root) {
  const override = process.env.CAREER_OPS_TRACKER?.trim();

  if (override) return path.resolve(resolveCodeRoot(process.cwd()), override);
  return path.resolve(
    fs.existsSync(path.join(root, "data/applications.md"))
      ? path.join(root, "data/applications.md")
      : path.join(root, "applications.md")
  );
}

export function resolveTrackerPath(root) {
  const candidate = rawTrackerPath(root);
  try {
    return fs.realpathSync(candidate);
  } catch {
    return candidate;
  }
}

export function trackerLinkDirs(root) {
  return [...new Set([path.dirname(resolveTrackerPath(root)), path.dirname(rawTrackerPath(root))])];
}

export function readTrackerFile(root, sibling) {
  const tracker = resolveTrackerPath(root);
  const file = sibling ? path.join(path.dirname(tracker), sibling) : tracker;
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}
