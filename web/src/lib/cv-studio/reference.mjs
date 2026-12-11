

export const REFERENCE_TABS = ["preview", "jd", "report"];

export const CAPTURE_TEXT_LIMIT = 200_000;

const TEXT_CAPTURE = new Set([".md", ".txt"]);

export function pickJobDescription({ reportText, archive, capture }) {
  const report = typeof reportText === "string" ? reportText : null;
  if (report !== null && archive.hasEmbeddedJdArchive(report)) {
    const text = archive.extractStrippedJdSection(report);
    if (text) return { kind: "text", source: "report", text };
  }
  if (capture && typeof capture.text === "string" && capture.text.trim()) {
    return { kind: "text", source: "capture", file: capture.file, text: capture.text.trim() };
  }
  if (capture) return { kind: "missing", reason: "capture-not-text", file: capture.file };
  if (report === null) return { kind: "missing", reason: "no-report" };
  const marker = archive.detectJdSectionMarker(report);
  if (marker) return { kind: "missing", reason: "not-verbatim", detail: typeof marker.reason === "string" ? marker.reason : undefined };
  return { kind: "missing", reason: "none" };
}

export function isInlineCapture(ext, bytes) {
  return TEXT_CAPTURE.has(String(ext).toLowerCase()) && Number.isFinite(bytes) && bytes <= CAPTURE_TEXT_LIMIT;
}

export function referenceTabForKey(current, key) {
  const i = REFERENCE_TABS.indexOf(current);
  if (i < 0) return null;
  const n = REFERENCE_TABS.length;
  if (key === "ArrowRight" || key === "ArrowDown") return REFERENCE_TABS[(i + 1) % n];
  if (key === "ArrowLeft" || key === "ArrowUp") return REFERENCE_TABS[(i - 1 + n) % n];
  if (key === "Home") return REFERENCE_TABS[0];
  if (key === "End") return REFERENCE_TABS[n - 1];
  return null;
}
