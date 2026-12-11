

import { canonicalJobKey } from "./core/url-key.mjs";
import { postingHref } from "./posting-url.mjs";

export const COMMUTE_FILE = "data/commute.tsv";

export const COMMUTE_PARAMS =  (["commute", "noremote", "nounknown"]);

export const COMMUTE_LIMITS = [15, 30, 45, 60, 90, 120];

const MAX_LIMIT = 24 * 60;

function placeText(value) {
  const s = String(value ?? "").replace(/\s+/g, " ").trim();
  return s === "-" || s === "-" ? "" : s;
}

function minutesOf(raw) {
  const s = String(raw ?? "").trim();
  if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s));
  return Number.isFinite(n) ? n : null;
}

export function parseCommuteTsv(text) {
  
  const index = { byUrl: new Map(), byKey: new Map(), error: null };
  const lines = String(text ?? "").replace(/^﻿/, "").split(/\r?\n/);
  const headAt = lines.findIndex((line) => line.trim() !== "");
  if (headAt < 0) return index;
  const head = lines[headAt].split("\t").map((cell) => cell.trim().toLowerCase());
  const col = (name) => head.indexOf(name);
  const iUrl = col("url");
  const iMin = col("min");
  const iPrecision = col("precision");
  const iLocation = col("location");
  if (iUrl < 0 || (iMin < 0 && iPrecision < 0)) {
    index.error = `${COMMUTE_FILE} has no url and min columns, so drive times are not shown.`;
    return index;
  }
  for (const line of lines.slice(headAt + 1)) {
    if (!line.trim()) continue;
    const cells = line.split("\t");
    const url = (cells[iUrl] ?? "").trim();
    if (!url) continue;
    const precision = iPrecision >= 0 ? (cells[iPrecision] ?? "").trim().toLowerCase() : "";
    
    let cell = null;
    if (precision === "remote") cell = "remote";
    else if (precision !== "unknown" && iMin >= 0) cell = minutesOf(cells[iMin]);
    const entry = { cell, location: iLocation >= 0 ? placeText(cells[iLocation]) : "" };
    index.byUrl.set(url, entry);
    const key = canonicalJobKey(url);
    if (key) index.byKey.set(key, entry);
  }
  return index;
}

export function commuteFor(index, url, location = "") {
  const href = String(url ?? "").trim();
  if (!href) return null;
  let entry = index.byUrl.get(href);
  if (!entry) {
    const key = canonicalJobKey(href);
    entry = key ? index.byKey.get(key) : undefined;
  }
  if (!entry) return null;
  const now = placeText(location);
  if (now && entry.location && now.toLowerCase() !== entry.location.toLowerCase()) return null;
  return entry.cell;
}

export function commuteByRow(applications, index, reportUrl = () => "") {
  
  const out = {};
  if (index.byUrl.size === 0) return out;
  for (const app of applications) {
    const url = postingHref(app.url) || postingHref(reportUrl(app));
    const cell = commuteFor(index, url, app.location ?? "");
    if (cell !== null) out[app.n] = cell;
  }
  return out;
}

export function commuteFilterFromParams(params) {
  const raw = (params.get("commute") ?? "").trim();
  const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
  return {
    max: Number.isInteger(n) && n <= MAX_LIMIT ? n : null,
    remote: params.get("noremote") !== "1",
    unknown: params.get("nounknown") !== "1",
  };
}

export function commutePasses(cell, filter) {
  if (filter.max == null) return true;
  if (cell === "remote") return filter.remote;
  if (typeof cell === "number") return cell <= filter.max;
  return filter.unknown;
}

export function commuteLabel(cell) {
  if (cell === "remote") return "Remote";
  if (typeof cell === "number") return `${cell} min`;
  return "";
}
