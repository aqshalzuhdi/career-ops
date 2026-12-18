import fs from "node:fs";

export const TRACKER_DEFAULT_HEADER = "| # | Date | Company | Role | Score | Status | PDF | Report | Notes |";
export const TRACKER_DEFAULT_SEPARATOR = "|---|------|---------|------|-------|--------|-----|--------|-------|";

/**
 * Ensures the markdown applications tracker table has a `Notes` column.
 * Idempotent: returns `{ changed: false }` when the file is missing, has no
 * recognizable tracker table header, or already includes a `Notes` column.
 *
 * @param {string} appsPath
 * @returns {{ changed: boolean, reason?: string }}
 */
export function ensureTrackerNotesColumn(appsPath) {
  if (!appsPath || !fs.existsSync(appsPath)) {
    return { changed: false, reason: "missing" };
  }
  const raw = fs.readFileSync(appsPath, "utf8");
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw.split(/\r?\n/);
  const hIdx = lines.findIndex(
    (l) => l.trim().startsWith("|") && /\bCompany\b/i.test(l) && /\bRole\b/i.test(l),
  );
  if (hIdx === -1) return { changed: false, reason: "no-header" };
  if (/\bNotes\b/i.test(lines[hIdx])) return { changed: false, reason: "exists" };

  const headerCols = lines[hIdx].split("|").length - 2;
  lines[hIdx] = lines[hIdx].replace(/\s*\|\s*$/, " | Notes |");
  if (hIdx + 1 < lines.length && /^\s*\|[\s\-:|]+\|\s*$/.test(lines[hIdx + 1])) {
    lines[hIdx + 1] = lines[hIdx + 1].replace(/\s*\|\s*$/, "|-------|");
  }
  for (let i = hIdx + 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim().startsWith("|")) break;
    const cols = line.split("|").length - 2;
    if (cols === headerCols) {
      lines[i] = line.replace(/\s*\|\s*$/, " | |");
    }
  }
  fs.writeFileSync(appsPath, lines.join(eol), "utf8");
  return { changed: true };
}
