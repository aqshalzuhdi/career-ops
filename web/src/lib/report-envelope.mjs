
export const OPEN_MARK = "<<report-md>>";
export const CLOSE_MARK = "<</report-md>>";

const OPENER_SRC = String.raw`^<<report-md>>[ \t]*$`;
const CLOSER_SRC = String.raw`^<<\/report-md>>[ \t]*$`;
const OPENER = new RegExp(OPENER_SRC, "gm");
const CLOSER_ALL = new RegExp(CLOSER_SRC, "gm");

export const REPORT_ENVELOPE_INSTRUCTION =
  `Do NOT save or edit any file, and do not run reserve-report-num.mjs or merge-tracker.mjs - the platform persists your output for you. Instead OUTPUT the finished report markdown inline, between two marker lines. The first line contains only \`${OPEN_MARK}\`, then the complete report (header, blocks A–G and the sections after them, Machine Summary YAML fence last), then a final line containing only \`${CLOSE_MARK}\`. Each marker appears exactly once. Emit the WHOLE report - never abbreviate, summarize, or write "unchanged"; the platform writes exactly these bytes to reports/.`;

export function parseReportEnvelope(text) {
  if (typeof text !== "string") {
    return { ok: false, error: "No agent output to read a report envelope from." };
  }
  const normalized = text.replace(/\r\n/g, "\n");

  const openers = [...normalized.matchAll(OPENER)];
  if (openers.length === 0) {
    return { ok: false, error: "The agent emitted no <<report-md>> envelope, so there is no report to save." };
  }
  if (openers.length > 1) {
    return { ok: false, error: `Found ${openers.length} <<report-md>> envelopes; refusing to guess which is the real report.` };
  }

  const opener = openers[0];
  const afterOpener = normalized.slice(opener.index + opener[0].length);
  const closers = [...afterOpener.matchAll(CLOSER_ALL)];
  if (closers.length === 0) {
    return { ok: false, error: "The <<report-md>> envelope was never closed - the report output is incomplete." };
  }
  if (closers.length !== 1) {
    return { ok: false, error: `Found ${closers.length} <<report-md>> closers; refusing to guess where the report ends.` };
  }
  const closer = closers[0];

  const markdown = afterOpener.slice(0, closer.index).replace(/^\n/, "").replace(/\n$/, "");
  if (!markdown.trim()) {
    return { ok: false, error: "The <<report-md>> envelope was empty - no report was written." };
  }
  if (!/^#\s/m.test(markdown)) {
    return { ok: false, error: "The report has no markdown title - the output is incomplete." };
  }
  if (!/##\s*Machine Summary/i.test(markdown)) {
    return { ok: false, error: "The report has no Machine Summary - the tracker row cannot be built from it." };
  }

  return { ok: true, markdown };
}

function couldBecomeMarker(line) {
  return (
    OPEN_MARK.startsWith(line) || CLOSE_MARK.startsWith(line) ||
    line.startsWith(OPEN_MARK) || line.startsWith(CLOSE_MARK)
  );
}

function completeMarker(re, s) {
  for (const m of s.matchAll(re)) {
    const after = m.index + m[0].length;
    if (s[after] === "\n") return { start: m.index, end: after + 1 };
  }
  return null;
}

export function createReportEnvelopeFilter() {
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
      return parseReportEnvelope(raw);
    },
  };
}
