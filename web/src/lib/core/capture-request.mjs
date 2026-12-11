

import { isJdRef, validateJdText } from "../jd-source.mjs";

export const MAX_CAPTURE_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_LABEL_CHARS = 200;

export function parseCaptureRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "bad request" };
  const { url, text, company, role, source } =  (body);
  if (source !== undefined && source !== null) {
    if (source !== "pasted") return { error: "bad request" };
    return parsePastedRequest( (body));
  }
  if (typeof url !== "string" || !url.trim()) return { error: "Paste a full job-posting URL (https://…)." };

  
  const input = { url: url.trim() };
  if (text !== undefined && text !== null) {
    if (typeof text !== "string") return { error: "bad request" };
    if (Buffer.byteLength(text, "utf8") > MAX_CAPTURE_TEXT_BYTES) return { error: "The job description is too long (2 MiB max)." };
    if (text.trim()) input.text = text;
  }
  const labels = parseLabels(company, role);
  if ("error" in labels) return labels;
  return { input: { ...input, ...labels.labels } };
}

function parseLabels(company, role) {
  
  const labels = {};
  for (const [key, value] of  ([["company", company], ["role", role]])) {
    if (value === undefined || value === null) continue;
    if (typeof value !== "string") return { error: "bad request" };
    const label = value.trim().slice(0, MAX_LABEL_CHARS);
    if (label) labels[key] = label;
  }
  return { labels };
}

function parsePastedRequest(body) {
  const { url, text, company, role, pipeline } = body;
  if (url !== undefined && url !== null && url !== "") return { error: "bad request" };
  if (pipeline !== undefined && typeof pipeline !== "boolean") return { error: "bad request" };
  if (text !== undefined && text !== null && typeof text !== "string") return { error: "bad request" };
  if (typeof text === "string" && Buffer.byteLength(text, "utf8") > MAX_CAPTURE_TEXT_BYTES) {
    return { error: "That job description is too long to store. Paste the posting itself, not the whole careers page." };
  }
  const checked = validateJdText(text);
  if (!checked.ok) return { error: checked.error };
  const labels = parseLabels(company, role);
  if ("error" in labels) return labels;
  return { input: { source: "pasted", text: checked.text, pipeline: pipeline !== false, ...labels.labels } };
}

export function captureWriterResult(stdout, stderr, exit) {
  const last = String(stdout ?? "").trim().split("\n").pop()?.trim() ?? "";
  if (last) {
    try {
      const parsed = JSON.parse(last);
      if (parsed && typeof parsed === "object" && parsed.ok === true) {
        return {
          ok: true,
          appended: parsed.appended === true,
          duplicate: parsed.duplicate === true,
          hasText: parsed.hasText === true,
          ...(typeof parsed.company === "string" ? { company: parsed.company } : {}),
          ...(typeof parsed.role === "string" ? { role: parsed.role } : {}),

          ...(isJdRef(parsed.reference) ? { reference: parsed.reference, archived: parsed.archived === true } : {}),
        };
      }
      if (parsed && typeof parsed === "object" && parsed.ok === false) {
        return { ok: false, error: String(parsed.error || "capture failed"), ...(parsed.invalid ? { invalid: true } : {}) };
      }
    } catch {

    }
  }
  const said = String(stderr ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^Node\.js v\d/.test(l));
  const why = said.find((l) => /^\w*Error\b/.test(l)) ?? said.pop();
  const how = exit?.signal ? `killed by ${exit.signal}` : exit?.code ? `exit code ${exit.code}` : "no result";
  return { ok: false, error: `capture writer failed (${how})${why ? `: ${why.slice(0, 200)}` : ""}` };
}
