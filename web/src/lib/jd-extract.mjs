

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { crc32, inflateRawSync } from "node:zlib";
import { resolveCodeRoot } from "./core/code-root.mjs";
import { extractPdfText } from "./pdf-text.mjs";
import { MAX_JD_CHARS } from "./jd-source.mjs";
import { jdUploadError, jdUploadFormat } from "./jd-upload.mjs";

export const MAX_DOCX_XML_BYTES = 8 * 1024 * 1024;

export const MAX_ZIP_ENTRIES = 5_000;

export const MAX_PDF_PAGES = 30;

export const PDF_TIMEOUT_MS = 20_000;

export const PDF_HEAP_MB = 256;

const PASTE = "Paste the posting text instead.";
const TOO_LONG = `That file holds more than ${MAX_JD_CHARS.toLocaleString("en-US")} characters of text, too long to store as one job description. Paste just the posting.`;

const fail = (error) => ({ ok: false, error });

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

function directoryFits(buf, at) {
  const total = buf.readUInt16LE(at + 10);
  const start = buf.readUInt32LE(at + 16);
  const end = start + buf.readUInt32LE(at + 12);
  if (total === 0 || total > MAX_ZIP_ENTRIES || end > at) return false;
  let p = start;
  for (let n = 0; n < total; n++) {
    if (p + 46 > end || buf.readUInt32LE(p) !== CEN_SIG) return false;
    p += 46 + buf.readUInt16LE(p + 28) + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return p === end;
}

export function readZipEntry(bytes, wanted, { maxBytes = MAX_DOCX_XML_BYTES } = {}) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) return { ok: false, reason: "not-zip" };
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let eocd = -1;
  for (let i = buf.length - 22, floor = Math.max(0, buf.length - 22 - 0xffff); i >= floor; i--) {
    if (buf.readUInt32LE(i) !== EOCD_SIG || i + 22 + buf.readUInt16LE(i + 20) > buf.length) continue;
    if (eocd === -1) eocd = i;
    if (directoryFits(buf, i)) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) return { ok: false, reason: "not-zip" };

  const total = buf.readUInt16LE(eocd + 10);
  const dirSize = buf.readUInt32LE(eocd + 12);
  const dirStart = buf.readUInt32LE(eocd + 16);

  if (buf.readUInt16LE(eocd + 4) !== 0 || buf.readUInt16LE(eocd + 6) !== 0 || buf.readUInt16LE(eocd + 8) !== total) return { ok: false, reason: "unsupported" };
  if (total === 0xffff || dirStart === 0xffffffff || dirSize === 0xffffffff) return { ok: false, reason: "unsupported" };
  if (total > MAX_ZIP_ENTRIES) return { ok: false, reason: "unsupported" };
  const dirEnd = dirStart + dirSize;
  if (dirEnd > eocd) return { ok: false, reason: "corrupt" };

  
  let found = null;
  let p = dirStart;
  for (let i = 0; i < total; i++) {
    if (p + 46 > dirEnd || buf.readUInt32LE(p) !== CEN_SIG) return { ok: false, reason: "corrupt" };
    const nameLen = buf.readUInt16LE(p + 28);
    const next = p + 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    if (next > dirEnd) return { ok: false, reason: "corrupt" };
    if (buf.toString("utf8", p + 46, p + 46 + nameLen) === wanted) {
      if (found) return { ok: false, reason: "corrupt" };
      found = {
        flags: buf.readUInt16LE(p + 8),
        method: buf.readUInt16LE(p + 10),
        crc: buf.readUInt32LE(p + 16),
        compSize: buf.readUInt32LE(p + 20),
        size: buf.readUInt32LE(p + 24),
        localOff: buf.readUInt32LE(p + 42),
      };
    }
    p = next;
  }

  if (p !== dirEnd) return { ok: false, reason: "corrupt" };
  if (!found) return { ok: false, reason: "missing" };

  const { flags, method, crc, compSize, size, localOff } = found;
  if (flags & 0x1) return { ok: false, reason: "encrypted" };
  if (compSize === 0xffffffff || size === 0xffffffff || localOff === 0xffffffff) return { ok: false, reason: "unsupported" };
  if (method !== 0 && method !== 8) return { ok: false, reason: "unsupported" };
  if (size > maxBytes) return { ok: false, reason: "too-large" };

  if (localOff + 30 > dirStart || buf.readUInt32LE(localOff) !== LOC_SIG) return { ok: false, reason: "corrupt" };
  const localNameLen = buf.readUInt16LE(localOff + 26);
  const start = localOff + 30 + localNameLen + buf.readUInt16LE(localOff + 28);
  const end = start + compSize;
  if (end > dirStart) return { ok: false, reason: "corrupt" };
  if (buf.readUInt16LE(localOff + 8) !== method || buf.toString("utf8", localOff + 30, localOff + 30 + localNameLen) !== wanted) return { ok: false, reason: "corrupt" };

  const raw = buf.subarray(start, end);
  let data;
  if (method === 0) {
    if (compSize !== size) return { ok: false, reason: "corrupt" };
    data = Buffer.from(raw);
  } else {
    try {

      data = inflateRawSync(raw, { maxOutputLength: size + 1 });
    } catch {
      return { ok: false, reason: "corrupt" };
    }
  }
  if (data.length !== size || crc32(data) >>> 0 !== crc) return { ok: false, reason: "corrupt" };
  return { ok: true, data };
}

function isXmlChar(n) {
  return n === 0x9 || n === 0xa || n === 0xd || (n >= 0x20 && n <= 0xd7ff) || (n >= 0xe000 && n <= 0xfffd) || (n >= 0x10000 && n <= 0x10ffff);
}

const NAMED = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" };

function decodeXmlEntities(s) {
  return s.replace(/&(?:(lt|gt|quot|apos|amp)|#[xX]([0-9a-fA-F]+)|#([0-9]+));/g, (_, name, hex, dec) => {
    if (name) return NAMED[name];
    const n = hex !== undefined ? parseInt(hex, 16) : Number(dec);
    return Number.isSafeInteger(n) && isXmlChar(n) ? String.fromCodePoint(n) : "";
  });
}

const DOCX_TOKEN = /(<!--|<!\[CDATA\[)|(<w:t)(?:[ \t\r\n]([^<>]*))?>|<w:(tab|br|cr)\b[^<>]*>|<\/w:(p|tc|tr)[ \t\r\n]*>|<(\/?)(w:tabs|mc:Fallback)\b([^<>]*)>/g;

const RUN_END = /<\/w:t[ \t\r\n]*>/y;

function readRun(source, from) {
  let text = "";
  for (let at = from; ; ) {
    const lt = source.indexOf("<", at);
    if (lt === -1) return { end: true };
    text += decodeXmlEntities(source.slice(at, lt));
    if (source.startsWith("<![CDATA[", lt)) {
      const end = source.indexOf("]]>", lt + 9);
      if (end === -1) return { end: true };
      text += source.slice(lt + 9, end);
      at = end + 3;
    } else if (source.startsWith("<!--", lt)) {
      const end = source.indexOf("-->", lt + 4);
      if (end === -1) return { end: true };
      at = end + 3;
    } else {
      RUN_END.lastIndex = lt;
      return RUN_END.test(source) ? { text, next: RUN_END.lastIndex } : { text: null, next: lt };
    }
  }
}

const DOCX_SEPARATOR = { tab: "\t", br: "\n", cr: "\n", p: "\n", tc: "\t", tr: "\n" };

export function docxXmlToText(xml, { maxChars = Infinity } = {}) {
  let out = "";
  let tabStops = 0;
  let fallback = 0;
  let paragraphEnd = false;
  const source = String(xml ?? "");
  const token = new RegExp(DOCX_TOKEN.source, "g");
  for (let m = token.exec(source); m; m = token.exec(source)) {
    const [, skip, run, runAttrs, inline, close, slash, container, attrs] = m;

    if (skip) {
      const end = source.indexOf(skip === "<!--" ? "-->" : "]]>", token.lastIndex);
      if (end === -1) break;
      token.lastIndex = end + 3;
      continue;
    }
    let text;
    if (run) {
      if (runAttrs?.endsWith("/")) continue;
      const read = readRun(source, token.lastIndex);
      if (read.end) break;
      token.lastIndex = read.next;

      if (read.text === null) continue;
      text = read.text;
    }
    if (container) {
      if (attrs.endsWith("/")) continue;
      const step = slash ? -1 : 1;
      if (container === "w:tabs") tabStops = Math.max(0, tabStops + step);
      else fallback = Math.max(0, fallback + step);
      continue;
    }
    if (fallback) continue;
    if (inline === "tab" && tabStops) continue;

    if (paragraphEnd && close !== "tc" && close !== "tr") out += "\n";
    paragraphEnd = close === "p";
    if (paragraphEnd) continue;
    out += text ?? DOCX_SEPARATOR[inline ?? close];
    if (out.length > maxChars) return null;
  }
  if (paragraphEnd) out += "\n";
  return tidy(out);
}

const WORD_NS = new Set(["http://schemas.openxmlformats.org/wordprocessingml/2006/main", "http://purl.oclc.org/ooxml/wordprocessingml/main"]);

const NS_MARKUP = /<!--|<!\[CDATA\[|<[^ \t\r\n<>!?\/"'=][^ \t\r\n<>\/"'=]*/g;
const NS_ATTRIBUTE = /[ \t\r\n]+([^ \t\r\n<>\/"'=]+)[ \t\r\n]*=[ \t\r\n]*(?:"([^"<]*)"|'([^'<]*)')/y;

function otherWordPrefix(xml) {
  const markup = new RegExp(NS_MARKUP.source, "g");
  const attribute = new RegExp(NS_ATTRIBUTE.source, "y");
  for (let m = markup.exec(xml); m; m = markup.exec(xml)) {
    if (m[0] === "<!--" || m[0] === "<![CDATA[") {
      const end = xml.indexOf(m[0] === "<!--" ? "-->" : "]]>", markup.lastIndex);
      if (end === -1) return false;
      markup.lastIndex = end + 3;
      continue;
    }

    attribute.lastIndex = markup.lastIndex;
    for (let a = attribute.exec(xml); a; a = attribute.exec(xml)) {
      markup.lastIndex = attribute.lastIndex;
      const [, name, double, single] = a;
      const prefix = name === "xmlns" ? "" : name.startsWith("xmlns:") ? name.slice(6) : null;
      if (prefix !== null && prefix !== "w" && WORD_NS.has(decodeXmlEntities(double ?? single))) return true;
    }
  }
  return false;
}

const DOCX_REFUSALS = {
  "not-zip": `That .docx could not be opened. Re-save it from Word, or ${PASTE.toLowerCase()}`,
  missing: `That .docx has no document text in it. Re-save it from Word, or ${PASTE.toLowerCase()}`,
  encrypted: "That .docx is password protected. Save an unlocked copy, or paste the posting text.",
  "too-large": TOO_LONG,
  unsupported: `That .docx uses a format this reader doesn't open. Save it again as .docx or PDF, or ${PASTE.toLowerCase()}`,
  corrupt: `That .docx is damaged and could not be read. Re-save it from Word, or ${PASTE.toLowerCase()}`,
};

function decodeXml(data) {
  const le = (data[0] === 0xff && data[1] === 0xfe) || (data[0] === 0x3c && data[1] === 0x00 && data[2] === 0x3f && data[3] === 0x00);
  const be = (data[0] === 0xfe && data[1] === 0xff) || (data[0] === 0x00 && data[1] === 0x3c && data[2] === 0x00 && data[3] === 0x3f);
  if (!le && !be) return data.toString("utf8");
  const bom = data[0] === 0xff || data[0] === 0xfe ? 2 : 0;

  const units = Buffer.from(data.subarray(bom, bom + ((data.length - bom) & ~1)));
  return (be ? units.swap16() : units).toString("utf16le");
}

export function extractDocx(bytes) {
  const entry = readZipEntry(bytes, "word/document.xml");
  if (!entry.ok) return fail(DOCX_REFUSALS[entry.reason]);
  const xml = decodeXml(entry.data);

  if (otherWordPrefix(xml)) return fail(DOCX_REFUSALS.unsupported);

  const text = docxXmlToText(xml, { maxChars: MAX_JD_CHARS * 2 });
  if (text === null) return fail(TOO_LONG);
  return finish(text, `That .docx has no readable text in it. ${PASTE}`);
}

const JD_PDF = {
  maxPages: MAX_PDF_PAGES,

  maxChars: MAX_JD_CHARS * 2,
  messages: {
    tooManyPages: `That PDF has more than ${MAX_PDF_PAGES} pages. Upload just the job description, or paste its text.`,
    tooMuchText: TOO_LONG,
    noText: `That PDF has no text layer, so it is probably a scan or an image. ${PASTE}`,
    password: "That PDF is password protected. Upload an unlocked copy, or paste the posting text.",
    invalid: `That PDF could not be read. ${PASTE}`,
    unavailable: `PDF reading isn't available in this install (the web app's dependencies are missing; run npm install in web/). ${PASTE}`,
  },
};
const PDF_TIMEOUT = `That PDF took too long to read. ${PASTE}`;
const PDF_MESSAGES = new Set(Object.values(JD_PDF.messages));

export async function readPdf(bytes, { load } = {}) {
  try {
    const text = await extractPdfText(bytes, { ...JD_PDF, ...(load ? { load } : {}) });
    return finish(text, JD_PDF.messages.noText);
  } catch (error) {

    const message = error instanceof Error && PDF_MESSAGES.has(error.message) ? error.message : JD_PDF.messages.invalid;
    return fail(message);
  }
}

function pdfScript() {
  return path.join(/* turbopackIgnore: true */ resolveCodeRoot(process.cwd(), process.env), "web", "scripts", `jd-pdf-text${".mjs"}`);
}

export function extractPdf(bytes, { timeoutMs = PDF_TIMEOUT_MS, script = pdfScript() } = {}) {
  if (!existsSync(/* turbopackIgnore: true */ script)) return Promise.resolve(fail(JD_PDF.messages.unavailable));

  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [`--max-old-space-size=${PDF_HEAP_MB}`, script],
      { env, timeout: timeoutMs, killSignal: "SIGKILL", maxBuffer: MAX_JD_CHARS * 6 + 4096, windowsHide: true, encoding: "utf8" },
      (error, stdout) => {
        if (error) {
          if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return resolve(fail(TOO_LONG));
          if (error.killed) return resolve(fail(PDF_TIMEOUT));
          return resolve(fail(JD_PDF.messages.invalid));
        }
        resolve(readPdfAnswer(stdout));
      },
    );

    child.stdin?.on("error", () => {});
    child.stdin?.end(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  });
}

function readPdfAnswer(stdout) {
  let answer;
  try {
    answer = JSON.parse(stdout);
  } catch {
    return fail(JD_PDF.messages.invalid);
  }
  if (answer?.ok === true && typeof answer.text === "string") return finish(answer.text, JD_PDF.messages.noText);
  if (answer?.ok === false && PDF_MESSAGES.has(answer.error)) return fail(answer.error);
  return fail(JD_PDF.messages.invalid);
}

const CONTROL = /[\u0001-\u0008\u000b\u000e-\u001f\u007f]/g;

export const MAX_TEXT_FILE_BYTES = MAX_JD_CHARS * 4;
const TEXT_FILE_TOO_LARGE = `That text file is larger than ${MAX_TEXT_FILE_BYTES / 1000} KB, more than this reader takes for one job description. ${PASTE}`;

export function extractText(bytes) {

  if (bytes.length > MAX_TEXT_FILE_BYTES) return fail(TEXT_FILE_TOO_LARGE);
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fail(`That file isn't UTF-8 text. Save it as UTF-8, or ${PASTE.toLowerCase()}`);
  }
  const binary = `That file looks like binary data, not text. ${PASTE}`;
  if (text.includes("\0")) return fail(binary);
  const stripped = text.replace(CONTROL, "");
  if (text.length - stripped.length > Math.max(8, text.length / 100)) return fail(binary);
  return finish(stripped, `That file is empty. ${PASTE}`);
}

function tidy(raw) {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/\f/g, "\n\n")
    .replace(/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/g, "")

    .replace(/(?<![ \t])[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function finish(raw, emptyMessage) {
  const text = tidy(raw);
  if (!text) return fail(emptyMessage);
  if (text.length > MAX_JD_CHARS) return fail(TOO_LONG);
  return { ok: true, text };
}

export async function extractJdFile(bytes, filename, { pdf } = {}) {
  try {
    if (!(bytes instanceof Uint8Array)) return fail(`That file could not be read. ${PASTE}`);
    const refused = jdUploadError({ name: filename, size: bytes.length });
    if (refused) return fail(refused);
    const format = jdUploadFormat(filename);
    if (format === "pdf") return await extractPdf(bytes, pdf);
    if (format === "docx") return extractDocx(bytes);
    return extractText(bytes);
  } catch {
    return fail(`That file could not be read. ${PASTE}`);
  }
}
