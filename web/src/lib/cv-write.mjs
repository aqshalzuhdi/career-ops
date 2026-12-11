export const CV_CONFLICT_ERROR = "cv.md changed somewhere else. Your text is still in this tab.";

const MAX_CV_BYTES = 200_000;

export function cvBaseMatches(disk, expected) {
  if (expected.exists !== disk.exists) return false;
  if (!disk.exists) return true;
  return disk.content === expected.content;
}

export function decideCvWrite(disk, body) {
  if (!body || typeof body.content !== "string") return { ok: false, status: 400, error: "content required" };
  if (Buffer.byteLength(body.content, "utf8") > MAX_CV_BYTES) {
    return { ok: false, status: 413, error: "CV is too large (over 200KB)" };
  }
  const expected = body.expected;
  if (!expected || typeof expected.content !== "string" || typeof expected.exists !== "boolean" || !cvBaseMatches(disk, { exists: expected.exists, content: expected.content })) {
    return { ok: false, status: 409, error: CV_CONFLICT_ERROR };
  }
  return { ok: true, backup: body.backup !== false };
}

export function cvIngestSaveBody(content, base) {
  return {
    content,
    expected: { content: base.content, exists: base.exists },
  };
}
