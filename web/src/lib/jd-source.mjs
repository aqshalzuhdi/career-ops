

export const JD_REF_PREFIX = "local:jds/";

export const MAX_JD_CHARS = 200_000;

export const MIN_JD_CHARS = 200;

const MAX_NAME_CHARS = 240;

const SAFE_FILENAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}._-]*\.(?:md|txt)$/u;

export function isJdRef(s) {
  if (typeof s !== "string" || !s.startsWith(JD_REF_PREFIX)) return false;
  const name = s.slice(JD_REF_PREFIX.length);
  return name.length <= MAX_NAME_CHARS && SAFE_FILENAME.test(name) && !name.includes("..");
}

export function jdRefPath(ref) {
  return isJdRef(ref) ? `jds/${ref.slice(JD_REF_PREFIX.length)}` : "";
}

export function validateJdText(text) {
  const t = typeof text === "string" ? text.replace(/\r\n?/g, "\n").trim() : "";
  if (!t) return { ok: false, reason: "empty", error: "Paste the job description first." };
  if (t.includes("\u0000")) return { ok: false, reason: "not-text", error: "That text contains a NUL character, so it can't be saved as a job description. Copy the posting again and paste it here." };
  if (t.length < MIN_JD_CHARS) {
    return { ok: false, reason: "too-short", error: `That is only ${t.length} characters. Paste the whole posting, not just the title.` };
  }
  if (t.length > MAX_JD_CHARS) {
    return { ok: false, reason: "too-long", error: "That job description is too long to store. Paste the posting itself, not the whole careers page." };
  }
  return { ok: true, text: t };
}
