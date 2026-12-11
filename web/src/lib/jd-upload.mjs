

import { validateJdText } from "./jd-source.mjs";

export const JD_UPLOAD_ACCEPT = ".pdf,.docx,.md,.markdown,.txt";

export const MAX_JD_UPLOAD_BYTES = 10_000_000;

const FORMATS = { ".pdf": "pdf", ".docx": "docx", ".md": "text", ".markdown": "text", ".txt": "text" };

const REFUSED = {
  ".doc": "Old Word .doc files can't be read reliably. Save it as .docx or PDF, or paste the text.",
  ".rtf": "RTF isn't supported. Save it as .docx or PDF, or paste the text.",
  ".odt": "OpenDocument .odt isn't supported. Save it as .docx or PDF, or paste the text.",
  ".pages": "Apple Pages files aren't supported. Export to PDF or Word, or paste the text.",
};

export function extensionOf(filename) {
  const name = String(filename ?? "");
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

export function jdUploadFormat(filename) {
  const ext = extensionOf(filename);
  return Object.hasOwn(FORMATS, ext) ? FORMATS[ext] : null;
}

export function jdUploadError(file) {
  const ext = extensionOf(file?.name);
  if (Object.hasOwn(REFUSED, ext)) return REFUSED[ext];
  if (!jdUploadFormat(file?.name)) return "Choose a PDF, Word (.docx), Markdown or text file, or paste the text.";
  if (!file.size) return "That file is empty. Choose the job description itself.";
  if (file.size > MAX_JD_UPLOAD_BYTES) return "That file is larger than 10 MB. Choose the job description itself, or paste the text.";
  return null;
}

export function readExtractResult(data) {
  const body =  (data && typeof data === "object" ? data : null);
  if (body && typeof body.text === "string" && body.text.trim()) return { ok: true, text: body.text };
  const message = body && typeof body.error === "string" && body.error ? body.error : "Could not read that file. Paste the posting text instead.";
  return { ok: false, message };
}

export const JD_EXTRACT_TIMEOUT_MS = 60_000;

const EXTRACT_TIMED_OUT = "Reading that file took too long. Paste the posting text instead.";
const EXTRACT_UNREACHABLE = "Could not reach career-ops to read that file.";

export async function requestJdExtract(file, { fetchImpl = globalThis.fetch, timeoutMs = JD_EXTRACT_TIMEOUT_MS } = {}) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const form = new FormData();
    form.append("file", file);
    const res = await fetchImpl("/api/jd/extract", { method: "POST", body: form, signal: abort.signal });

    const data = await res.json().catch(() => null);
    if (abort.signal.aborted) return { ok: false, message: EXTRACT_TIMED_OUT };
    return readExtractResult(data);
  } catch {
    return { ok: false, message: abort.signal.aborted ? EXTRACT_TIMED_OUT : EXTRACT_UNREACHABLE };
  } finally {
    clearTimeout(timer);
  }
}

export function shortFileName(name) {
  const base = String(name ?? "").split(/[\\/]/).pop() || "the file";
  return base.length > 60 ? `${base.slice(0, 57)}…` : base;
}

export function uploadedTextStatus({ name, text, replaced }) {
  const file = shortFileName(name);
  const length = String(text ?? "").replace(/\r\n?/g, "\n").trim().length;
  const checked = validateJdText(text);
  if (!checked.ok) {
    return { error: true, message: `Read only ${length.toLocaleString("en-US")} characters from ${file}, too few for a job description. Check the file, or paste the whole posting.` };
  }
  const replacing = replaced ? ", replacing the text that was here" : "";
  return { error: false, message: `Read ${length.toLocaleString("en-US")} characters from ${file}${replacing}. Check the text, then Add to pipeline or Evaluate.` };
}
