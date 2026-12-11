
import {
  closeSync, existsSync, fchmodSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync,
  renameSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

import { sectionKind } from "./pipeline-sections.mjs";

const MAX_URL_LEN = 2048;
const CHECKBOX_LINE = /^(\s*-\s*)\[([ xX])\](.*)$/;

export function postingUrl(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s || s.length > MAX_URL_LEN) return null;
  if (/[\0\r\n]/.test(s)) return null;
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (!u.hostname) return null;
  if (u.username || u.password) return null;
  return s;
}

export function jdReference(raw) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s.startsWith(JD_REF_PREFIX)) return null;
  const name = s.slice(JD_REF_PREFIX.length);
  if (name.length > MAX_JD_NAME_LEN || name.includes("..") || !JD_NAME.test(name)) return null;
  return s;
}

const JD_REF_PREFIX = "local:jds/";
const MAX_JD_NAME_LEN = 240;

const JD_NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}._-]*\.(?:md|txt)$/u;

export function inboxRowTarget(raw) {
  return postingUrl(raw) ?? jdReference(raw);
}

export function jobUrlFromRest(rest) {
  return postingUrl(rest.split("|")[0]);
}

const SECTION_HEADING = /^##\s/;

function candidateLines(lines) {
  const heads = lines.map((line) => line.trim());
  const pending = heads.findIndex((t) => sectionKind(t) === "pending");
  const ok = new Array(lines.length).fill(false);
  if (pending !== -1) {
    for (let i = pending + 1; i < lines.length && !SECTION_HEADING.test(heads[i]); i++) ok[i] = true;
    return ok;
  }
  let underProcessed = false;
  for (let i = 0; i < lines.length; i++) {
    if (SECTION_HEADING.test(heads[i])) underProcessed = sectionKind(heads[i]) === "processed";
    else ok[i] = !underProcessed;
  }
  return ok;
}

export function applyInboxSkip(text, url, done) {
  const parsed = inboxRowTarget(url);
  if (!parsed) return { ok: false, error: "invalid-url" };

  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const endedWithNl = /\r?\n$/.test(text);
  const lines = text.split(/\r?\n/);
  if (endedWithNl && lines[lines.length - 1] === "") lines.pop();

  const candidate = candidateLines(lines);
  const want = done ? "x" : " ";
  let matched = 0;
  let changed = 0;

  for (let i = 0; i < lines.length; i++) {
    if (!candidate[i]) continue;
    const m = lines[i].match(CHECKBOX_LINE);
    if (!m) continue;
    const rest = m[3];
    const target = inboxRowTarget(rest.split("|")[0]);
    if (target !== parsed) continue;
    matched += 1;
    const currentlyDone = m[2].toLowerCase() === "x";
    if (currentlyDone === done) continue;
    lines[i] = `${m[1]}[${want}]${rest}`;
    changed += 1;
  }

  if (matched === 0) return { ok: false, error: "unmatched" };
  return {
    ok: true,
    text: lines.join(nl) + (endedWithNl ? nl : ""),
    matched,
    changed,
  };
}

function isIgnorableDirectoryFsyncError(err) {
  return ["EINVAL", "ENOTSUP", "ENOSYS"].includes(err?.code)
    || (process.platform === "win32" && ["EACCES", "EPERM"].includes(err?.code));
}

function atomicWrite(file, content) {
  const fileStat = lstatSync(file, { throwIfNoEntry: false });
  const target = fileStat?.isSymbolicLink() ? realpathSync(file) : file;
  const tmp = `${target}.tmp-${process.pid}-${randomUUID()}`;
  let fd = null;
  let dirFd = null;
  try {
    const mode = existsSync(target) ? statSync(target).mode & 0o7777 : null;
    fd = openSync(tmp, "wx", 0o600);
    if (mode !== null) fchmodSync(fd, mode);
    writeFileSync(fd, content, "utf8");
    fsyncSync(fd);
    closeSync(fd);
    fd = null;
    renameSync(tmp, target);
    try {
      dirFd = openSync(dirname(target), "r");
      fsyncSync(dirFd);
    } catch (err) {
      if (!isIgnorableDirectoryFsyncError(err)) throw err;
    } finally {
      if (dirFd !== null) closeSync(dirFd);
      dirFd = null;
    }
  } catch (err) {
    if (fd !== null) closeSync(fd);
    if (dirFd !== null) closeSync(dirFd);
    try { unlinkSync(tmp); } catch {  }
    throw err;
  }
}

export async function setInboxSkip(pipelinePath, url, done, withLock, lockOptions = {}) {
  const parsed = inboxRowTarget(url);
  if (!parsed) return { ok: false, error: "invalid-url" };

  const run = () => {
    let md;
    try {
      md = readFileSync(pipelinePath, "utf8");
    } catch (err) {
      if (err && err.code === "ENOENT") return { ok: false, error: "not-found" };
      throw err;
    }
    const result = applyInboxSkip(md, parsed, done);
    if (!result.ok) return result;
    if (result.changed > 0) atomicWrite(pipelinePath, result.text);
    return result;
  };

  try {
    return await withLock(pipelinePath, run, lockOptions);
  } catch (err) {
    if (err && err.name === "LockTimeoutError") return { ok: false, error: "busy" };
    throw err;
  }
}
