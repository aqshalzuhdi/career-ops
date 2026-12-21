import fs from "node:fs";
import path from "node:path";
import { listOutputPdfNames } from "@/lib/output-pdf-names.mjs";

export type PipelineCvSource = "cv_md" | "tailored_cv" | "upload";

export type SavedPipelineCvRef = {
  id: string;
  source: PipelineCvSource;
  filename?: string;
  text?: string;
  updatedAt: string;
};

export type ResolvedCvReference = {
  source: PipelineCvSource;
  label: string;
  filename?: string;
  text: string;
  fallbackUsed: boolean;
};

const MAX_REF_TEXT_CHARS = 60_000;

export function sanitizePipelineId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[^a-z0-9_-]/gi, "");
  return cleaned && cleaned.length <= 80 ? cleaned : null;
}

export function isValidCvSource(raw: unknown): raw is PipelineCvSource {
  return raw === "cv_md" || raw === "tailored_cv" || raw === "upload";
}

function refDir(root: string): string {
  return path.join(root, ".career-ops-web", "pipeline-cv-refs");
}

function refPath(root: string, pipelineId: string): string {
  return path.join(refDir(root), `${pipelineId}.json`);
}

export function readSavedPipelineCvRef(root: string, rawId: string): SavedPipelineCvRef | null {
  const id = sanitizePipelineId(rawId);
  if (!id) return null;
  try {
    const file = refPath(root, id);
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<SavedPipelineCvRef>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      id,
      source: isValidCvSource(parsed.source) ? parsed.source : "cv_md",
      filename: typeof parsed.filename === "string" ? parsed.filename : undefined,
      text: typeof parsed.text === "string" ? parsed.text : undefined,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeSavedPipelineCvRef(root: string, ref: SavedPipelineCvRef): SavedPipelineCvRef {
  const id = sanitizePipelineId(ref.id);
  if (!id) throw new Error("Invalid pipeline id");
  const normalized: SavedPipelineCvRef = {
    id,
    source: isValidCvSource(ref.source) ? ref.source : "cv_md",
    ...(ref.filename ? { filename: ref.filename.slice(0, 180) } : {}),
    ...(typeof ref.text === "string" ? { text: ref.text.slice(0, MAX_REF_TEXT_CHARS) } : {}),
    updatedAt: ref.updatedAt || new Date().toISOString(),
  };
  fs.mkdirSync(refDir(root), { recursive: true });
  fs.writeFileSync(refPath(root, id), JSON.stringify(normalized, null, 2), "utf8");
  return normalized;
}

export function clearUploadedPipelineCvRef(root: string, rawId: string): SavedPipelineCvRef | null {
  const existing = readSavedPipelineCvRef(root, rawId);
  if (!existing) return null;
  const next: SavedPipelineCvRef = {
    id: existing.id,
    source: existing.source === "upload" ? "cv_md" : existing.source,
    updatedAt: new Date().toISOString(),
  };
  return writeSavedPipelineCvRef(root, next);
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<\/?(p|div|li|h[1-6]|tr|br|section|header|footer|article)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function findTailoredCvFile(
  root: string,
  options: { reportNum?: number | string | null; company?: string },
): { pdfPath?: string; htmlPath?: string; filename: string } | null {
  const outputDir = path.join(root, "output");
  if (!fs.existsSync(outputDir)) return null;

  const isFile = (p: string) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  };
  const pdfNames = listOutputPdfNames(outputDir, isFile);
  let matchedPdf: string | null = null;

  const reportStr = options.reportNum != null ? String(options.reportNum).replace(/\D/g, "") : "";
  if (reportStr) {
    const padded = reportStr.padStart(3, "0");
    matchedPdf = pdfNames.find((name) => name.includes(`-${padded}-`) || name.startsWith(`${padded}-`) || name.includes(`-${reportStr}.pdf`)) ?? null;
  }
  if (!matchedPdf && options.company) {
    const slug = options.company.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (slug.length >= 2) {
      matchedPdf = pdfNames.find((name) => name.toLowerCase().includes(slug)) ?? null;
    }
  }
  if (!matchedPdf) return null;

  const basePdfPath = path.join(outputDir, matchedPdf);
  const editedPdfPath = basePdfPath.replace(/\.pdf$/i, "-edited.pdf");
  const pdfPath = isFile(editedPdfPath) ? editedPdfPath : basePdfPath;
  const editedHtmlCandidate = basePdfPath.replace(/\.pdf$/i, "-edited.html");
  const htmlCandidate = basePdfPath.replace(/\.pdf$/i, ".html");
  const chosenHtml = isFile(editedHtmlCandidate) ? editedHtmlCandidate : (isFile(htmlCandidate) ? htmlCandidate : undefined);
  return {
    pdfPath: isFile(pdfPath) ? pdfPath : undefined,
    htmlPath: chosenHtml,
    filename: path.basename(pdfPath),
  };
}

export async function readTailoredCvText(
  root: string,
  options: { reportNum?: number | string | null; company?: string },
  extractPdfText?: (bytes: ArrayBuffer) => Promise<string>,
): Promise<{ text: string; filename: string } | null> {
  const found = findTailoredCvFile(root, options);
  if (!found) return null;
  if (found.htmlPath) {
    try {
      const html = fs.readFileSync(found.htmlPath, "utf8");
      const text = stripHtmlToText(html);
      if (text.length >= 40) return { text: text.slice(0, MAX_REF_TEXT_CHARS), filename: found.filename };
    } catch {}
  }
  if (found.pdfPath && extractPdfText) {
    try {
      const buf = fs.readFileSync(found.pdfPath);
      const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      const text = (await extractPdfText(ab)).trim();
      if (text.length >= 40) return { text: text.slice(0, MAX_REF_TEXT_CHARS), filename: found.filename };
    } catch {}
  }
  return null;
}

export async function resolvePipelineCvReference(params: {
  root: string;
  kind: string;
  pipelineId?: string | null;
  reportNum?: number | string | null;
  company?: string;
  requestedSource?: unknown;
  cvMdText: string;
  extractPdfText?: (bytes: ArrayBuffer) => Promise<string>;
}): Promise<ResolvedCvReference> {
  const { root, kind, pipelineId, reportNum, company, requestedSource, cvMdText, extractPdfText } = params;
  const fallback: ResolvedCvReference = {
    source: "cv_md",
    label: "cv.md",
    text: cvMdText,
    fallbackUsed: false,
  };

  // Cover Letter rule: automatically prefer tailored CV when available, else fallback to cv.md.
  if (kind === "cover") {
    const tailored = await readTailoredCvText(root, { reportNum: reportNum ?? pipelineId, company }, extractPdfText);
    if (tailored) {
      return {
        source: "tailored_cv",
        label: `Tailored CV (${tailored.filename})`,
        filename: tailored.filename,
        text: tailored.text,
        fallbackUsed: false,
      };
    }
    return { ...fallback, fallbackUsed: true };
  }

  const saved = pipelineId ? readSavedPipelineCvRef(root, pipelineId) : null;
  const desired: PipelineCvSource = isValidCvSource(requestedSource)
    ? requestedSource
    : (saved?.source ?? "cv_md");

  if (desired === "upload") {
    if (saved?.text?.trim()) {
      return {
        source: "upload",
        label: saved.filename ? `Lampiran CV (${saved.filename})` : "Lampiran CV",
        filename: saved.filename,
        text: saved.text,
        fallbackUsed: false,
      };
    }
    return { ...fallback, fallbackUsed: true };
  }

  if (desired === "tailored_cv") {
    const tailored = await readTailoredCvText(root, { reportNum: reportNum ?? pipelineId, company }, extractPdfText);
    if (tailored) {
      return {
        source: "tailored_cv",
        label: `Tailored CV (${tailored.filename})`,
        filename: tailored.filename,
        text: tailored.text,
        fallbackUsed: false,
      };
    }
    return { ...fallback, fallbackUsed: true };
  }

  return fallback;
}
