import { isDeepStrictEqual } from "node:util";
import * as yaml from "js-yaml";

const q = ( s) => JSON.stringify(s);

function scalar(value) {
  return typeof value === "string" ? q(value) : String(value);
}

function indentOf(line) {
  return /^[ ]*/.exec(line)?.[0] ?? "";
}

function isBlankOrComment(line) {
  const trimmed = line.trim();
  return trimmed === "" || trimmed.startsWith("#");
}

function trailingComment(value) {
  const flow = /^\s*[[{]/.test(value);
  let quote = "";
  let closedAt = -1;
  let scalarStart = true;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    const prev = i === 0 ? " " : value[i - 1];
    if (quote) {
      if (quote === '"' && c === "\\") i++;
      else if (c === quote && quote === "'" && value[i + 1] === "'") i++;
      else if (c === quote) [quote, closedAt] = ["", i];
    } else if (/\s/.test(c)) {
      continue;
    } else if ((c === '"' || c === "'") && scalarStart) {
      quote = c;
      scalarStart = false;
    } else if (c !== "#" || !/\s/.test(prev)) {
      const mappingColon = c === ":" && (closedAt === i - 1 || /^$|[\s,[\]{}]/.test(value[i + 1] ?? ""));
      scalarStart = flow && (/[[{,]/.test(c) || mappingColon);
    } else {
      let start = i;
      while (start > 0 && /\s/.test(value[start - 1])) start--;
      return value.slice(start);
    }
  }
  return "";
}

function findSection(lines, section) {
  const headers = lines.flatMap((line, i) => (line.startsWith(`${section}:`) ? [i] : []));
  if (headers.length === 0) return -1;
  if (headers.length > 1 || !/^\s*(#.*)?$/.test(lines[headers[0]].slice(section.length + 1))) return null;
  const start = headers[0];
  let end = start + 1;
  while (end < lines.length && (isBlankOrComment(lines[end]) || /^\s/.test(lines[end]))) end++;

  while (end > start + 1 && (lines[end - 1].trim() === "" || /^#/.test(lines[end - 1]))) end--;
  return { start, end };
}

function listItems(lines, at, end, indent) {
  let last = at;
  let dash = -1;
  for (let i = at + 1; i < end; i++) {
    if (isBlankOrComment(lines[i])) continue;
    const width = indentOf(lines[i]).length;
    if (/^\s*- /.test(lines[i]) && width >= indent.length) {
      last = i;
      if (dash === -1) dash = width;
    } else if (dash !== -1 && width > dash) {

      last = i;
    } else break;
  }
  const firstItem = lines.slice(at + 1, last + 1).find((line) => /^\s*- /.test(line));
  const itemIndent = firstItem ? indentOf(firstItem) : `${indent}  `;
  const kept = lines.slice(at + 1, last + 1).flatMap((line) => {
    if (line.trim().startsWith("#")) return [line];

    const value = line.replace(/^\s*(?:-\s+)?/, "").replace(/^[^\s"'#:]+:(?=\s|$)/, "");
    const comment = trailingComment(value).trim();
    return comment ? [`${itemIndent}${comment}`] : [];
  });
  return { last, kept, itemIndent };
}

function setSection(lines, section, values) {
  const found = findSection(lines, section);
  if (found === null) return false;
  if (found === -1) {
    if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    if (lines.length > 0 && lines[lines.length - 1].trim() !== "") lines.push("");
    lines.push(`${section}:`, "");
    return setSection(lines, section, values);
  }

  const { start } = found;
  let { end } = found;
  const firstChild = lines.slice(start + 1, end).find((line) => !isBlankOrComment(line));
  const indent = firstChild ? indentOf(firstChild) : "  ";
  for (const [key, value] of Object.entries(values)) {
    let at = -1;
    for (let i = start + 1; i < end && at === -1; i++) {
      if (lines[i].startsWith(`${indent}${key}:`)) at = i;
    }
    let block;
    if (Array.isArray(value)) {
      const items = value.map((item) => q(item));
      if (at === -1) {
        block = items.length ? [`${indent}${key}:`, ...items.map((item) => `${indent}  - ${item}`)] : [`${indent}${key}: []`];
      } else {
        const rest = lines[at].slice(indent.length + key.length + 1);
        const comment = trailingComment(rest);
        if (rest.slice(0, rest.length - comment.length).trim() === "") {
          const { last, kept, itemIndent } = listItems(lines, at, end, indent);
          const next = items.length
            ? [`${indent}${key}:${comment}`, ...kept, ...items.map((item) => `${itemIndent}- ${item}`)]
            : [`${indent}${key}: []${comment}`, ...kept];
          lines.splice(at, last - at + 1, ...next);
          end += next.length - (last - at + 1);
          continue;
        }
        lines[at] = `${indent}${key}: [${items.join(", ")}]${comment}`;
        continue;
      }
    } else if (at !== -1) {
      lines[at] = `${indent}${key}: ${scalar(value)}${trailingComment(lines[at].slice(indent.length + key.length + 1))}`;
      continue;
    } else {
      block = [`${indent}${key}: ${scalar(value)}`];
    }

    let insert = start + 1;
    for (let i = start + 1; i < end; i++) if (/^\s+\S/.test(lines[i])) insert = i + 1;
    lines.splice(insert, 0, ...block);
    end += block.length;
  }
  return true;
}

export function patchProfileText(source, patch, expected) {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  for (const [section, values] of Object.entries(patch)) {
    if (!setSection(lines, section, values)) return null;
  }
  if (lines[lines.length - 1] !== "") lines.push("");
  const text = lines.join(eol);
  try {
    return isDeepStrictEqual(yaml.load(text), expected) ? text : null;
  } catch {
    return null;
  }
}

export function patchTopLevelKey(source, key, value, expected) {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const at = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (at === -1) {
    if (value !== undefined) {
      if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
      if (lines.length > 0 && lines[lines.length - 1].trim() !== "") lines.push("");
      lines.push(`${key}: ${q(value)}`);
    }
  } else if (value === undefined) {
    lines.splice(at, 1);
  } else {
    lines[at] = `${key}: ${q(value)}${trailingComment(lines[at].slice(key.length + 1))}`;
  }
  if (lines[lines.length - 1] !== "") lines.push("");
  const text = lines.join(eol);
  try {
    return isDeepStrictEqual(yaml.load(text), expected) ? text : null;
  } catch {
    return null;
  }
}

const EXAMPLE_PERSON = {
  candidate: ["full_name", "email", "phone", "location", "linkedin", "portfolio_url", "github", "twitter"],
  target_roles: ["primary", "archetypes"],
  narrative: ["headline", "exit_story", "superpowers", "proof_points"],
  compensation: ["target_range", "minimum", "location_flexibility"],
  location: ["country", "city", "timezone", "visa_status", "authorized_in"],
};

export function firstProfileText(template) {
  const seed = yaml.load(template);
  if (!seed || typeof seed !== "object" || Array.isArray(seed)) return template;
  
  const expected = { ...seed };
  
  const patch = {};
  for (const [section, keys] of Object.entries(EXAMPLE_PERSON)) {
    const values =  (expected[section]);
    if (!values || typeof values !== "object") continue;
    const present = keys.filter((key) => key in values);
    if (present.length === 0) continue;
    patch[section] = Object.fromEntries(present.map((key) => [key, Array.isArray(values[key]) ? [] : ""]));
    expected[section] = { ...values, ...patch[section] };
  }
  return patchProfileText(template, patch, expected) ?? yaml.dump(expected, { lineWidth: 100, noRefs: true });
}
