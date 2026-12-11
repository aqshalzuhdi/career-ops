import { standardKind } from "./cv-match.mjs";

export function reportNumberFromCell(cell) {
  const match = /\[(\d+)\]\(/.exec(String(cell ?? ""));
  return match ? Number.parseInt(match[1], 10) : null;
}

function untaggedArtifactKind(pdfPath) {
  const base = String(pdfPath ?? "").split(/[/\\]/).pop() ?? "";

  const standard = standardKind(base.toLowerCase().replace(/\.overflow(-\d+)?(\.[^.]*)$/, "$2"));
  if (standard) return standard;
  const name = base.toLowerCase().replace(/\.[^.]*$/, "");
  if (name.startsWith("cv-")) return "cv";
  if (/^cover([-_]|$)/.test(name) || /[-_]cover$/.test(name)) return "cover";
  return "cv";
}

export function parsePdfManifestRows(indexText) {
  const rows = [];
  for (const line of String(indexText ?? "").split(/\r?\n/)) {
    if (!line.trim() || line.startsWith("#")) continue;
    const columns = line.split("\t");
    const reportId = columns[0]?.trim() ?? "";
    const pdf = columns[1]?.trim() ?? "";
    const html = columns[2]?.trim() ?? "";
    const format = columns[3]?.trim() ?? "";
    const date = columns[4]?.trim() ?? "";
    const rawKind = (columns[5] ?? "").trim().toLowerCase();

    let kind = "unknown";
    if (rawKind === "cover") kind = "cover";
    else if (rawKind === "cv") kind = "cv";
    else if (rawKind === "") kind = untaggedArtifactKind(pdf);

    rows.push({
      reportId,
      pdf,
      html,
      format,
      date,
      kind,
    });
  }
  return rows;
}

export function pdfIndexEntryForReport(indexText, reportNumber, kind = "cv") {
  if (!Number.isInteger(reportNumber)) return { found: false, path: null, html: null };
  const entry = pdfIndexEntriesByReport(indexText, kind).get(reportNumber);
  return entry ? { found: true, ...entry } : { found: false, path: null, html: null };
}

export function pdfIndexEntriesByReport(indexText, kind = "cv") {
  const wanted = kind === "cover" ? "cover" : "cv";
  const entries = new Map();
  for (const row of parsePdfManifestRows(indexText)) {
    if (!/^\d+$/.test(row.reportId) || row.kind !== wanted) continue;
    const n = Number(row.reportId);
    if (!entries.has(n)) entries.set(n, { path: row.pdf || null, html: row.html || null });
  }
  return entries;
}

export function readyReportNumbers(entries, reports, isContained) {
  const ready = new Set();
  for (const n of reports) {
    const entry = entries.get(n);
    if (entry?.path && isContained(entry.path)) ready.add(n);
  }
  return ready;
}

export function pdfPathForReport(indexText, reportNumber, kind = "cv") {
  const entry = pdfIndexEntryForReport(indexText, reportNumber, kind);
  return entry.found ? entry.path : null;
}
