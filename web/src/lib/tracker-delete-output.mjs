
export function parseOrphanReport(stderr) {
  for (const line of String(stderr ?? "").split(/\r?\n/)) {
    const cell =
      line.match(/^\(report file would be orphaned: (.*)\)\s*$/)?.[1] ??
      line.match(/^Note: report file may now be orphaned - (.*)$/)?.[1];
    if (cell === undefined) continue;
    const text = cell.trim();
    if (!text) return null;
    const link = text.match(/^\[[^\]]*\]\((.+)\)$/);
    return link ? link[1].trim().replace(/^(?:\.\.\/)+/, "") : text;
  }
  return null;
}
