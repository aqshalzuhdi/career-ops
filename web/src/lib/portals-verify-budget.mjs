import fs from "node:fs";
import * as yaml from "js-yaml";

export const VERIFY_FLOOR_MS = 110_000;
export const VERIFY_PER_ENTRY_MS = 250;

export const VERIFY_CAP_MS = 1_140_000;

export function countVerifiableEntries(file) {
  let doc;
  try {
    doc = yaml.load(fs.readFileSync(file, "utf8"));
  } catch {
    return 0;
  }
  if (!doc || typeof doc !== "object") return 0;
  let n = 0;
  for (const key of ["tracked_companies", "job_boards"]) {
    const list = doc[key];
    if (!Array.isArray(list)) continue;
    for (const entry of list) if (entry && typeof entry === "object" && entry.enabled !== false) n++;
  }
  return n;
}

export function verifyTimeoutMs(entries) {
  const n = Number.isFinite(entries) && entries > 0 ? Math.floor(entries) : 0;
  return Math.min(VERIFY_CAP_MS, Math.max(VERIFY_FLOOR_MS, n * VERIFY_PER_ENTRY_MS));
}
