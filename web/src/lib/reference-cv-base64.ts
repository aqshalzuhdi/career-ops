import { extractDocx, extractText, readZipEntry } from "@/lib/jd-extract.mjs";
import { extractPdfWithLinks } from "@/lib/pdf-text.mjs";

const MAX_DECODED_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_CHARS = 120_000;

export type ReferenceCvParseResult =
  | { ok: true; text: string; format: "pdf" | "docx" | "text"; links: string[] }
  | { ok: false; error: string };

function hasPrefix(bytes: Uint8Array, sig: number[]): boolean {
  if (bytes.length < sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[i] !== sig[i]) return false;
  }
  return true;
}

function detectBlockedExecutableOrBinary(bytes: Uint8Array): string | null {
  if (hasPrefix(bytes, [0x4d, 0x5a])) {
    return "File executable Windows (PE/MZ) tidak diizinkan pada referenceCv.";
  }
  if (hasPrefix(bytes, [0x7f, 0x45, 0x4c, 0x46])) {
    return "File executable Linux (ELF) tidak diizinkan pada referenceCv.";
  }
  if (
    hasPrefix(bytes, [0xfe, 0xed, 0xfa, 0xce]) ||
    hasPrefix(bytes, [0xfe, 0xed, 0xfa, 0xcf]) ||
    hasPrefix(bytes, [0xce, 0xfa, 0xed, 0xfe]) ||
    hasPrefix(bytes, [0xcf, 0xfa, 0xed, 0xfe]) ||
    hasPrefix(bytes, [0xca, 0xfe, 0xba, 0xbe])
  ) {
    return "File binary executable (Mach-O/Java) tidak diizinkan pada referenceCv.";
  }
  if (hasPrefix(bytes, [0x23, 0x21])) {
    return "File script executable (#!) tidak diizinkan pada referenceCv.";
  }
  if (hasPrefix(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return "Format Word .doc lama tidak didukung. Gunakan PDF, .docx, atau file teks UTF-8.";
  }
  if (
    hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47]) ||
    hasPrefix(bytes, [0xff, 0xd8, 0xff]) ||
    hasPrefix(bytes, [0x47, 0x49, 0x46, 0x38]) ||
    hasPrefix(bytes, [0x1f, 0x8b]) ||
    hasPrefix(bytes, [0x52, 0x61, 0x72, 0x21]) ||
    hasPrefix(bytes, [0x37, 0x7a, 0xbc, 0xaf])
  ) {
    return "Format file tidak didukung. referenceCv hanya menerima PDF, Word (.docx), atau file teks yang dapat dibaca.";
  }
  return null;
}

function decodeBase64Strict(raw: string): Uint8Array | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let b64 = trimmed;
  const dataUriMatch = trimmed.match(/^data:([^;,]+)?(?:;[^;,]+)*;base64,([\s\S]+)$/i);
  if (dataUriMatch) {
    b64 = dataUriMatch[2];
  }
  const normalized = b64.replace(/\s+/g, "");
  if (!normalized || normalized.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) return null;
  const buf = Buffer.from(normalized, "base64");
  if (buf.length === 0) return null;
  return new Uint8Array(buf);
}

function extractDocxLinks(bytes: Uint8Array): string[] {
  const rels = readZipEntry(bytes, "word/_rels/document.xml.rels", { maxBytes: 1024 * 1024 });
  if (!rels.ok) return [];
  const xml = rels.data.toString("utf8");
  const links: string[] = [];
  const seen = new Set<string>();
  for (const m of xml.matchAll(/Target="(https?:\/\/[^"]+|mailto:[^"]+|tel:[^"]+)"/gi)) {
    const url = m[1].replace(/&amp;/g, "&").trim();
    if (url && !seen.has(url)) {
      seen.add(url);
      links.push(url);
    }
  }
  return links;
}

function extractTextLinks(text: string): string[] {
  const links: string[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(/\[[^\]]*\]\((https?:\/\/[^)\s]+)\)|(?:https?:\/\/[^\s|,)>]+)/gi)) {
    const url = (m[1] || m[0]).replace(/[.,;]+$/, "").trim();
    if (url && !seen.has(url)) {
      seen.add(url);
      links.push(url);
    }
  }
  return links;
}

export async function parseReferenceCvBase64(raw: unknown): Promise<ReferenceCvParseResult> {
  if (typeof raw !== "string" || !raw.trim()) {
    return { ok: false, error: "referenceCv wajib diisi dalam format base64 file (PDF, .docx, atau teks)." };
  }
  const bytes = decodeBase64Strict(raw);
  if (!bytes) {
    return { ok: false, error: "referenceCv harus berupa string base64 yang valid." };
  }
  if (bytes.length > MAX_DECODED_BYTES) {
    return { ok: false, error: "Ukuran file referenceCv melebihi batas maksimum 10 MB." };
  }

  const blocked = detectBlockedExecutableOrBinary(bytes);
  if (blocked) {
    return { ok: false, error: blocked };
  }

  if (hasPrefix(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    try {
      const { text, links } = await extractPdfWithLinks(bytes, {
        maxPages: 25,
        maxChars: MAX_TEXT_CHARS,
        messages: {
          tooManyPages: "PDF referenceCv melebihi batas 25 halaman.",
          tooMuchText: "Teks PDF referenceCv terlalu panjang.",
          noText: "PDF referenceCv tidak memiliki teks yang bisa dibaca (mungkin hasil scan gambar).",
          password: "PDF referenceCv dilindungi password.",
          invalid: "File PDF referenceCv rusak atau tidak valid.",
          unavailable: "Parser PDF tidak tersedia di server.",
        },
      });
      return { ok: true, text: text.slice(0, MAX_TEXT_CHARS), format: "pdf", links };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Gagal membaca file PDF referenceCv.",
      };
    }
  }

  if (hasPrefix(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    const res = extractDocx(bytes);
    if (!res.ok) {
      return { ok: false, error: res.error || "File .docx referenceCv tidak valid atau tidak dapat dibaca." };
    }
    return { ok: true, text: res.text.slice(0, MAX_TEXT_CHARS), format: "docx", links: extractDocxLinks(bytes) };
  }

  const textRes = extractText(bytes);
  if (!textRes.ok) {
    return {
      ok: false,
      error: "referenceCv bukan file PDF, Word (.docx), atau file teks UTF-8 yang dapat dibaca.",
    };
  }
  return { ok: true, text: textRes.text.slice(0, MAX_TEXT_CHARS), format: "text", links: extractTextLinks(textRes.text) };
}
