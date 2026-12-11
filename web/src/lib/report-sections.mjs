

const HEADING_PREFIX = /^\s*(?:Block\s+([A-Z])(?:[).:]\s*|\s+(?:[-–-]+\s*)?)|([A-Z])[).:]\s*)/i;

const HEADING_LETTER = /^(?:Block\s+([A-Z])(?:[).:]|\s)|([A-Z])[).:])/i;

import { isStarTableHeader, parsePipeTable } from "./report-tables.mjs";

export function cleanHeading(h) {
  const stripped = h
    .replace(HEADING_PREFIX, "")
    .replace(/\s*\((?:lead|verdict|draft)\)\s*$/i, "")
    .trim();
  return stripped || h.trim();
}

export function authorLetter(heading) {
  const match = heading.match(HEADING_LETTER);
  return (match?.[1] ?? match?.[2])?.toUpperCase() ?? null;
}

export function isVerdictHeading(heading) {
  if (/\((?:lead|verdict)\)\s*$/i.test(heading.trim())) return true;
  return /^verdict$/i.test(cleanHeading(heading));
}

export const APPLY_LINE = 4.0;

export function flaggedPosting(legitimacy) {
  const s = String(legitimacy ?? "").toLowerCase();

  return /caut|precau|suspic|sospech|scam|fake|dikkatli|şüpheli|谨慎|審慎|疑似/.test(s);
}

export function applyLineLabel(score, legitimacy) {
  if (score == null || score === "") return null;
  const n = typeof score === "number" ? score : Number(String(score).match(/(\d+(?:[.,]\d+)?)/)?.[1]?.replace(",", "."));
  if (!Number.isFinite(n)) return null;
  if (n < APPLY_LINE) return "Below the apply line";
  return flaggedPosting(legitimacy) ? "Check the posting first" : "Recommended";
}

export function legitimacyTone(l) {
  const s = l.toLowerCase();
  if (s.includes("high") || s.includes("confian") || s.includes("legit") || s.includes("güven") || s.includes("高置信") || s.includes("高信心")) return "good";
  if (s.includes("caution") || s.includes("precau") || s.includes("caut") || s.includes("dikkatli") || s.includes("谨慎") || s.includes("審慎")) return "warn";
  if (s.includes("suspic") || s.includes("sospech") || s.includes("scam") || s.includes("fake") || s.includes("şüpheli") || s.includes("疑似")) return "bad";
  return "muted";
}

export function applyCtaQuiet(opts) {
  return applyLineLabel(opts?.score) === "Below the apply line" || flaggedPosting(opts?.legitimacy);
}

export function isLeadSection(section) {
  if (section?.letter === "B") return true;
  return /\b(cv match|match with cv)\b/i.test(cleanHeading(section?.heading ?? ""));
}

export function firstProseParagraph(md) {
  const withoutTables = String(md ?? "")
    .split("\n")
    .map((l) => (/^\s*\|/.test(l) ? "" : l))
    .join("\n");
  return (
    withoutTables
      .split(/\n{2,}/)
      .map((p) => p.replace(/^#+\s+/, "").trim())
      .find((p) => p && !/^[-*]{3,}$/.test(p) && !/^\*\*[^*]+:\*\*/.test(p)) ?? ""
  );
}

export function verdictReason(opts) {
  const fromVerdict = firstProseParagraph(opts?.verdictContent ?? "");
  if (fromVerdict) return plainInline(fromVerdict);
  const fromIntro = firstProseParagraph(opts?.intro ?? "");
  if (fromIntro) return plainInline(fromIntro);
  const report = String(opts?.report ?? "");
  if (!/^---\s*$/m.test(report)) return "";
  const header = report.split(/^---\s*$/m)[0] ?? "";
  const stripped = header
    .replace(/^#\s+.*$/m, "")
    .replace(/^\s*\*\*[^*]+:\*\*.*$/gm, "")
    .trim();
  return plainInline(firstProseParagraph(stripped));
}

function plainInline(text) {
  return String(text ?? "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1");
}

function normalizeNewlines(text) {
  return String(text ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

export function splitSections(body) {
  
  const intro = [];
  
  const sections = [];
  
  let cur = null;
  for (const line of normalizeNewlines(body).split("\n")) {
    const h = line.match(/^##\s+(.*)$/);
    if (h) {
      if (cur) sections.push({ heading: cur.heading, letter: cur.letter, content: cur.lines.join("\n").trim() });
      const heading = h[1].trim();
      cur = { heading, letter: authorLetter(heading), lines: [] };
    } else if (cur) {
      cur.lines.push(line);
    } else {
      intro.push(line);
    }
  }
  if (cur) sections.push({ heading: cur.heading, letter: cur.letter, content: cur.lines.join("\n").trim() });
  return { intro: intro.join("\n").trim(), sections };
}

const PREVIEW_MAX = 96;

export function sectionPreview(md) {
  const clip = (s) => (s.length > PREVIEW_MAX ? s.slice(0, PREVIEW_MAX).trimEnd() + "…" : s);
  const plain = (s) => s.replace(/[*_`>#|]/g, "").replace(/\s+/g, " ").trim();
  const table = parsePipeTable(md);
  const n = table?.rows.length ?? 0;
  if (table && isStarTableHeader(table.header)) return `${n} interview stor${n === 1 ? "y" : "ies"}`;
  const text = plain(
    md
      .replace(/^#+\s.*$/gm, "")
      .replace(/```[\s\S]*?```/g, "")
      .replace(/^\s*\|.*$/gm, ""),
  );
  if (text) return clip(text.split(/(?<=[.!?])\s/)[0] ?? text);
  if (!table) return "";
  if (table.header.length === 2) {
    return clip(table.rows.map(([k, v]) => `${plain(k ?? "")}: ${plain(v ?? "")}`).join(" · "));
  }
  return `${n} row${n === 1 ? "" : "s"}`;
}

export function archetypeCaption(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  return `Archetype: ${text}`;
}
