
import fs from "node:fs";
import path from "node:path";
import { isJdRef, jdRefPath, MAX_JD_CHARS } from "./jd-source.mjs";

export const MAX_LOCAL_JD_BYTES = MAX_JD_CHARS * 4 + 16 * 1024;

export const MIN_LOCAL_JD_CHARS = 200;

const NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;
const NONBLOCK = fs.constants.O_NONBLOCK ?? 0;

export function readLocalJd(dataRoot, ref) {
  if (!isJdRef(ref)) {
    return { ok: false, error: "That is not a job description saved by career-ops (expected local:jds/{file}.md). No AI run was started." };
  }
  const reference =  (ref);
  const jdsDir = path.join(dataRoot, "jds");
  const file = path.join(dataRoot, jdRefPath(reference));

  if (path.dirname(file) !== jdsDir) {
    return { ok: false, error: "That job description reference points outside jds/. No AI run was started." };
  }

  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | NOFOLLOW | NONBLOCK);
  } catch (err) {
    const code =  (err).code;
    if (code === "ENOENT") return { ok: false, error: `The saved job description ${reference} is missing. Paste it again. No AI run was started.` };
    if (code === "ELOOP" || code === "EMLINK") return { ok: false, error: "That saved job description is a link, not a file, so it was not read. No AI run was started." };
    return { ok: false, error: `The saved job description ${reference} could not be read. No AI run was started.` };
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return { ok: false, error: "That saved job description is not a regular file, so it was not read. No AI run was started." };

    if (fs.lstatSync(file).isSymbolicLink()) return { ok: false, error: "That saved job description is a link, not a file, so it was not read. No AI run was started." };
    if (path.dirname(fs.realpathSync(file)) !== fs.realpathSync(jdsDir)) {
      return { ok: false, error: "That job description reference points outside jds/. No AI run was started." };
    }
    if (stat.size > MAX_LOCAL_JD_BYTES) {
      return { ok: false, error: "That saved job description is too large to evaluate. No AI run was started." };
    }
    const buf = Buffer.alloc(stat.size);
    let read = 0;
    while (read < stat.size) {
      const n = fs.readSync(fd, buf, read, stat.size - read, read);
      if (n === 0) break;
      read += n;
    }
    const text = buf.subarray(0, read).toString("utf8").replace(/\r\n?/g, "\n").trim();
    if (text.includes("\u0000")) {
      return { ok: false, error: "That saved job description is not text, so it was not evaluated. No AI run was started." };
    }
    if (text.length < MIN_LOCAL_JD_CHARS) {
      return { ok: false, error: "That saved job description is too short to score. Paste the whole posting. No AI run was started." };
    }
    return { ok: true, reference, text };
  } catch {
    return { ok: false, error: `The saved job description ${reference} could not be read. No AI run was started.` };
  } finally {
    fs.closeSync(fd);
  }
}

export function isLocalInput(input) {
  return typeof input === "string" && /^local:/i.test(input.trim());
}

const WORKER_READ_CAPTURE = /^local:jds\/[\p{L}\p{N}][\p{L}\p{M}\p{N}._-]*\.(?:pdf|html)$/u;

export function isWorkerReadLocalCapture(input) {
  return typeof input === "string" && input.length <= 250 && WORKER_READ_CAPTURE.test(input) && !input.includes("..");
}
