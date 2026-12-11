

import fs from "node:fs";
import path from "node:path";
import { NOTES_START, NOTES_END, profilePath } from "./profile-memory.mjs";
import { renderSection } from "./personalization.mjs";

export class UnsureProfileParseError extends Error {
  constructor(reason) {
    super(`modes/_profile.md was left untouched: ${reason}`);
    this.name = "UnsureProfileParseError";
    this.code = "PROFILE_PARSE_UNSURE";
  }
}

export function mergeSections(existingMd, rendered, core) {
  const { scanHeadings, SECTIONS } = core;

  for (const [id, body] of Object.entries(rendered ?? {})) {
    if (typeof body !== "string") throw new TypeError(`mergeSections: rendered["${id}"] must be a string (call renderSection first)`);
  }
  const text = String(existingMd ?? "");
  const { heads, unsure } = scanHeadings(text);
  if (unsure) throw new UnsureProfileParseError(unsure);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const bodyOf = (id) => rendered[id].replace(/\r?\n/g, eol);

  const edits = [];
  const missing = [];
  for (const s of SECTIONS) {
    if (rendered?.[s.id] === undefined) continue;
    const found = heads.filter((h) => h.level === 2 && h.heading === s.heading);
    if (found.length > 1) throw new UnsureProfileParseError(`"${s.heading}" appears ${found.length} times`);
    if (found.length === 0) {
      missing.push(s);
      continue;
    }
    const h = found[0];
    const region = text.slice(h.bodyStart, h.end);
    if (region.includes(NOTES_START) || region.includes(NOTES_END)) {
      throw new UnsureProfileParseError(`"${s.heading}" contains the assistant's notes block`);
    }

    const lead = /^(?:[ \t]*\r?\n)*/.exec(region)[0];
    const trail = /\s*$/.exec(region.slice(lead.length))[0];
    if (lead.length === region.length) {

      const open = h.bodyStart > h.start && text[h.bodyStart - 1] === "\n" ? eol : eol + eol;
      edits.push({ start: h.bodyStart, end: h.end, text: open + bodyOf(s.id) + eol + (h.end < text.length ? eol : "") });
    } else {
      edits.push({ start: h.bodyStart + lead.length, end: h.end - trail.length, text: bodyOf(s.id) });
    }
  }

  const notes = heads.findIndex((h) => h.level === 2 && text.slice(h.bodyStart, h.end).includes(NOTES_START));
  if (missing.length) {
    const at = notes === -1 ? text.length : heads[notes].start;
    const before = text.slice(0, at);
    const gap = !before ? "" : !before.endsWith("\n") ? eol + eol : /(?:^|\n)[ \t]*\r?\n$/.test(before) ? "" : eol;
    const block = missing.map((s) => `${s.heading}${eol}${eol}${bodyOf(s.id)}${eol}`).join(eol);
    edits.push({ start: at, end: at, text: gap + block + (at < text.length ? eol : "") });
  }

  let out = text;
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);

  const names = heads.map((h) => h.heading);
  names.splice(notes === -1 ? names.length : notes, 0, ...missing.map((s) => s.heading));
  const after = scanHeadings(out);
  if (after.unsure || after.heads.length !== names.length || after.heads.some((h, i) => h.heading !== names[i])) {
    throw new UnsureProfileParseError("the new text would change where the file's sections begin and end");
  }
  return out;
}

export function templatePath(codeRoot) {
  return path.join(/* turbopackIgnore: true */ codeRoot, "modes", "_profile.template.md");
}

function readExact(file) {
  let buf;
  try {
    buf = fs.readFileSync(file);
  } catch (err) {
    if (err?.code === "ENOENT") return null;
    throw err;
  }
  const text = buf.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(buf)) throw new UnsureProfileParseError(`${path.basename(file)} is not valid UTF-8`);
  return text;
}

function readTemplate(codeRoot) {
  const tpl = readExact(templatePath(codeRoot));
  if (tpl === null || !tpl.trim()) throw new Error("modes/_profile.template.md is missing from the career-ops checkout");
  return tpl;
}

export function readPersonalizationState(dataRoot, codeRoot, core) {
  const user = readExact(profilePath(dataRoot));
  return { exists: user !== null, sections: core.sectionState(user ?? "", readTemplate(codeRoot)) };
}

export function savePersonalization({ dataRoot, codeRoot, patch, dryRun = false, write, core }) {
  const ids = Object.keys(patch);
  const file = profilePath(dataRoot);
  const base = readExact(file) ?? readTemplate(codeRoot);
  const rendered = {};
  for (const id of ids) rendered[id] = renderSection(id, patch[id]);
  const merged = mergeSections(base, rendered, core);
  if (!dryRun) write(file, merged);
  return { ids, merged };
}
