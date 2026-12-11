

import fs from "node:fs";
import { profilePath } from "./profile-memory.mjs";

const TARGET_ROLES_HEADING = /^#{1,6}\s+Your Target Roles\s*$/i;
const MARKDOWN_HEADING = /^#{1,6}\s/;
const SEPARATOR_CELL = /^:?-+:?$/;

function stripHtmlComments(line, inComment) {
  let visible = "";
  let rest = line;
  while (rest) {
    if (inComment) {
      const end = rest.indexOf("-->");
      if (end < 0) return [visible, true];
      rest = rest.slice(end + 3);
      inComment = false;
      continue;
    }
    const start = rest.indexOf("<!--");
    if (start < 0) return [visible + rest, false];
    visible += rest.slice(0, start);
    rest = rest.slice(start + 4);
    inComment = true;
  }
  return [visible, inComment];
}

export function parseProfileArchetypes(text) {
  const names = [];
  let inSection = false;
  let inComment = false;
  let inTable = false;
  let headerSeen = false;
  for (const raw of String(text ?? "").split("\n")) {
    const wasInComment = inComment;
    let visible;
    [visible, inComment] = stripHtmlComments(raw, inComment);
    const line = visible.trim();

    if (!line && (wasInComment || raw.includes("<!--"))) continue;
    if (MARKDOWN_HEADING.test(line)) {
      if (inSection) break;
      inSection = TARGET_ROLES_HEADING.test(line);
      continue;
    }
    if (!inSection) continue;
    if (!line.startsWith("|")) {
      if (inTable) break;
      continue;
    }
    inTable = true;
    if (!headerSeen) {
      headerSeen = true;
      continue;
    }

    const first = line.slice(1).split("|")[0].trim();
    if (SEPARATOR_CELL.test(first)) continue;
    const name = first.replace(/^[*_]+|[*_]+$/g, "").trim();
    if (name) names.push(name);
  }
  return names;
}

export function readProfileArchetypes(dataRoot) {
  let text;
  try {
    text = fs.readFileSync(profilePath(dataRoot), "utf8");
  } catch (err) {
    if (err?.code === "ENOENT") return [];
    throw err;
  }
  return parseProfileArchetypes(text);
}
