
import { PAGE_FORMATS } from "./page-formats.mjs";

export const OPEN_MARK = "<<cv-html";
export const CLOSE_MARK = "<</cv-html>>";
export const JSON_OPEN_MARK = "<<cv-json";
export const JSON_CLOSE_MARK = "<</cv-json>>";

const OPENER_SRC = String.raw`^\`?<<cv-(html|json)(?:[ \t]+format="([^"\n]*)")?(?:[ \t]+country="([^"\n]*)")?>>\`?[ \t]*$`;
const CLOSER_SRC = String.raw`^\`?<<\/cv-(html|json)>>\`?[ \t]*$`;
const OPENER = new RegExp(OPENER_SRC, "gm");
const CLOSER = new RegExp(CLOSER_SRC, "m");
const CLOSER_ALL = new RegExp(CLOSER_SRC, "gm");

export function cvEnvelopeInstruction({ setting = null, letterCountries = [] } = {}) {
  return `Do NOT save or edit any file. The platform persists your output for you. Instead OUTPUT one JSON object, the modes/pdf.md JSON Input Schema, between two marker lines. ${pageFormatSentences(setting, letterCountries)} Then the JSON object alone, with no markdown fence and no HTML, then a final line containing only \`${JSON_CLOSE_MARK}\`. Each marker appears exactly once. The platform builds the HTML from this JSON and runs the same checks as the CLI. Keep experience roles newest-first. Reorder bullets inside a role, never the roles themselves.`;
}

function pageFormatSentences(setting, letterCountries) {
  if (setting === "a4" || setting === "letter") {
    return `The first line contains only the opening marker \`${JSON_OPEN_MARK} format="${setting}">>\`, and nothing else on that line. The user's profile sets page_format to ${setting}, so do not choose a page size yourself.`;
  }
  if (setting === "auto" && letterCountries.length > 0) {
    return `The user's profile sets page_format to auto: the page size follows the hiring entity's country, and the platform picks it from the code you give. Read that country from the evaluation report's market signals (jurisdiction, currency, benefits and legal vocabulary; for a remote role, the entity that receives the CV). The first line contains only the opening marker carrying its ISO 3166-1 alpha-2 code, for example \`${JSON_OPEN_MARK} country="DE">>\`, and nothing else on that line. If you cannot tell the country, use \`${JSON_OPEN_MARK}>>\` instead.`;
  }
  return `The first line contains only the opening marker carrying your chosen page format, \`${JSON_OPEN_MARK} format="a4">>\` or \`${JSON_OPEN_MARK} format="letter">>\`, and nothing else on that line. Choose letter for a US/Canada company, otherwise a4.`;
}

export function parseCvEnvelope(text) {
  if (typeof text !== "string") {
    return { ok: false, error: "No agent output to read a CV envelope from." };
  }

  const normalized = text.replace(/\r\n/g, "\n");

  const openers = [...normalized.matchAll(OPENER)];
  if (openers.length === 0) {
    return { ok: false, error: "The agent emitted no CV envelope, so there is no CV to render." };
  }
  if (openers.length > 1) {
    const label = openers.every((opener) => opener[1] === "html") ? "<<cv-html>>" : "CV";
    return { ok: false, error: `Found ${openers.length} ${label} envelopes; refusing to guess which is the real CV.` };
  }

  const opener = openers[0];
  const kind = opener[1] === "json" ? "json" : "html";
  const afterOpener = normalized.slice(opener.index + opener[0].length);
  const closer = CLOSER.exec(afterOpener);
  if (!closer) {
    return { ok: false, error: `The <<cv-${kind}>> envelope was never closed. The CV output is incomplete.` };
  }
  if (closer[1] !== kind) {
    return { ok: false, error: `The <<cv-${kind}>> envelope was closed by <</cv-${closer[1]}>>.` };
  }

  const body = afterOpener.slice(0, closer.index).replace(/^\n/, "").replace(/\n$/, "");
  if (!body.trim()) {
    return { ok: false, error: `The <<cv-${kind}>> envelope was empty. No CV was tailored.` };
  }

  const warnings = [];
  const declared = opener[2];
  let format = null;
  if (declared !== undefined) {
    const lower = declared.trim().toLowerCase();
    if (PAGE_FORMATS.has(lower)) format = lower;
    else warnings.push(`Unrecognized page format "${declared}"; ignoring it.`);
  }
  const country = opener[3] === undefined ? null : opener[3].trim() || null;

  if (kind === "html") {
    if (!/<\/html\s*>/i.test(body)) {
      return { ok: false, error: "The CV was cut off before its closing </html> tag. The output is incomplete." };
    }
    return { ok: true, kind, html: body, format, country, warnings };
  }

  let jsonBody = body;
  if (kind === "json") {
    const stripped = stripJsonCodeFence(body);
    if (stripped !== body) {
      jsonBody = stripped;
      warnings.push("The agent wrapped the payload in a markdown code fence; the fence was ignored.");
    }
  }

  let payload;
  try {
    payload = JSON.parse(jsonBody);
  } catch {
    return { ok: false, error: "The <<cv-json>> envelope was not valid JSON, so there is no CV to render." };
  }
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "The <<cv-json>> envelope must hold one JSON object, so there is no CV to render." };
  }
  return { ok: true, kind, payload, format, country, warnings };
}

function couldBecomeMarker(line) {
  const bare = line.startsWith("`") ? line.slice(1) : line;
  const marks = [OPEN_MARK, CLOSE_MARK, JSON_OPEN_MARK, JSON_CLOSE_MARK];
  return marks.some((mark) => mark.startsWith(bare) || bare.startsWith(mark));
}

function stripJsonCodeFence(body) {
  const lines = body.split("\n");
  let start = 0;
  if (!/^\s*```/.test(lines[start])) return body;
  const openOnly = lines[start] === "```" || /^\s*```\S+\s*$/.test(lines[start]);
  if (!openOnly) return body;
  start = 1;
  let end = lines.length;
  while (end > start && !lines[end - 1].trim()) end--;
  if (end > start && /^\s*```\s*$/.test(lines[end - 1])) return lines.slice(start, end - 1).join("\n");
  return body;
}

function completeMarker(re, s) {
  for (const m of s.matchAll(re)) {
    const after = m.index + m[0].length;
    if (s[after] === "\n") return { start: m.index, end: after + 1 };
  }
  return null;
}

export function createCvEnvelopeFilter() {
  let raw = "";
  let pending = "";
  let carry = "";
  let inBody = false;

  return {
    push(chunk) {
      const text = String(chunk ?? "");
      raw += text;

      const withCarry = carry + text;
      carry = withCarry.endsWith("\r") ? "\r" : "";
      pending += (carry ? withCarry.slice(0, -1) : withCarry).replace(/\r\n/g, "\n");
      let display = "";
      for (;;) {
        if (!inBody) {
          const opener = completeMarker(OPENER, pending);
          if (opener) {
            display += pending.slice(0, opener.start);
            pending = pending.slice(opener.end);
            inBody = true;
            continue;
          }

          const tailStart = pending.lastIndexOf("\n") + 1;
          const cut = couldBecomeMarker(pending.slice(tailStart)) ? tailStart : pending.length;
          display += pending.slice(0, cut);
          pending = pending.slice(cut);
          return display;
        }
        const closer = completeMarker(CLOSER_ALL, pending);
        if (closer) {

          pending = pending.slice(closer.end);
          inBody = false;
          continue;
        }

        const tailStart = pending.lastIndexOf("\n") + 1;
        pending = pending.slice(tailStart);
        return display;
      }
    },

    flush() {

      const held = inBody ? "" : pending + carry;
      pending = "";
      carry = "";
      return held;
    },

    result() {
      return parseCvEnvelope(raw);
    },
  };
}
