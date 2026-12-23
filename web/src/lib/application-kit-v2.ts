import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import {
  extractContactInfo,
  renderCoverLetterTemplateHtml,
  renderCvTemplateHtml,
  renderInlineMarkdownWithLinks,
  resolveTemplateByKind,
} from "@/lib/core/template-render.mjs";
import { careerOpsRoot } from "@/lib/career-ops";

export const DEFAULT_SYNC_DISABLED_MSG =
  "Mode sinkronus (async: false) tidak tersedia saat ini. Gunakan async: true dengan callbackUrl.";

export const APPLICATION_KIT_TONE_EXAMPLES = [
  "formal professional",
  "warm and concise",
  "executive strategic",
  "technical direct",
  "enthusiastic startup-friendly",
] as const;

export type ApplicationKitModuleOptions = {
  generatePdf: boolean;
  template: string | null;
  format: "a4" | "letter";
  presetId: string | null;
  promptId: string | null;
  language: string;
  tone: string | null;
};

export type ApplicationKitPdfOutput = {
  base64: string;
  filename: string;
  mimeType: "application/pdf";
  sizeBytes: number;
  pageCount?: number;
  templateUsed?: string;
};

export function parseApplicationKitModuleOptions(
  raw: unknown,
  globalLanguage?: string | null,
  globalTone?: string | null,
  fallbackPresetId?: string | null,
  fallbackPromptId?: string | null,
): ApplicationKitModuleOptions {
  const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const fmtRaw = String(obj.format || "a4").trim().toLowerCase();
  const format: "a4" | "letter" = fmtRaw === "letter" ? "letter" : "a4";
  const lang =
    (typeof obj.language === "string" && obj.language.trim()) ||
    (typeof globalLanguage === "string" && globalLanguage.trim()) ||
    "en";
  const tone =
    (typeof obj.tone === "string" && obj.tone.trim()) ||
    (typeof globalTone === "string" && globalTone.trim()) ||
    null;
  return {
    generatePdf: obj.generatePdf === true,
    template: typeof obj.template === "string" && obj.template.trim() ? obj.template.trim() : null,
    format,
    presetId:
      (typeof obj.presetId === "string" && obj.presetId.trim()) ||
      (typeof fallbackPresetId === "string" && fallbackPresetId.trim()) ||
      null,
    promptId:
      (typeof obj.promptId === "string" && obj.promptId.trim()) ||
      (typeof fallbackPromptId === "string" && fallbackPromptId.trim()) ||
      null,
    language: lang,
    tone,
  };
}

export function escapeHtml(s: string): string {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function markdownToSimpleHtml(md: string, contactInfo?: ReturnType<typeof extractContactInfo>): string {
  const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };
  const inline = (txt: string) => renderInlineMarkdownWithLinks(txt, contactInfo || null);

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (/^###\s+/.test(line)) {
      closeList();
      out.push(`<h3>${inline(line.replace(/^###\s+/, ""))}</h3>`);
    } else if (/^##\s+/.test(line)) {
      closeList();
      out.push(`<h2>${inline(line.replace(/^##\s+/, ""))}</h2>`);
    } else if (/^#\s+/.test(line)) {
      closeList();
      out.push(`<h1>${inline(line.replace(/^#\s+/, ""))}</h1>`);
    } else if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      out.push(`<li>${inline(line.replace(/^[-*]\s+/, ""))}</li>`);
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  return out.join("\n");
}

function extractTemplateStyleBlock(codeRoot: string, dataRoot: string, templateRel: string | null): string {
  if (!templateRel) return "";
  const candidates = [
    path.join(dataRoot, templateRel),
    path.join(codeRoot, templateRel),
  ];
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, "utf8");
      const matches = [...raw.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
      if (matches.length > 0) {
        return matches.map((m) => m[1]).join("\n").trim();
      }
    } catch {
    }
  }
  return "";
}

function buildPrintableHtml(
  markdown: string,
  kind: "cv" | "cover_letter",
  format: "a4" | "letter",
  title: string,
  templateName: string | null,
  customCss?: string,
  contactInfo?: ReturnType<typeof extractContactInfo>,
): string {
  const pageSize = format === "letter" ? "8.5in 11in" : "210mm 297mm";
  const bodyHtml = markdownToSimpleHtml(markdown, contactInfo);
  const templateLabel = templateName ? escapeHtml(templateName) : "default";
  const accent = kind === "cover_letter" ? "#0f172a" : "#111827";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<meta name="x-template" content="${templateLabel}" />
<style>
  @page { size: ${pageSize}; margin: 0.55in; }
  * { box-sizing: border-box; }
  body {
    font-family: "Helvetica Neue", Arial, "Liberation Sans", sans-serif;
    font-size: 9.5pt;
    line-height: 1.42;
    color: #18181b;
    margin: 0;
    padding: 0;
  }
  h1 { font-size: 16pt; margin: 0 0 6pt; color: ${accent}; border-bottom: 1.5px solid ${accent}; padding-bottom: 4pt; }
  h2 { font-size: 10.5pt; text-transform: uppercase; letter-spacing: 0.04em; margin: 12pt 0 4pt; color: ${accent}; border-bottom: 0.75px solid #d4d4d8; padding-bottom: 2pt; }
  h3 { font-size: 9.5pt; margin: 8pt 0 2pt; color: #18181b; }
  p { margin: 0 0 5pt; }
  ul { margin: 2pt 0 6pt; padding-left: 14pt; }
  li { margin: 0 0 2pt; }
  a { color: #1d4ed8; text-decoration: none; }
${customCss ? `\n/* Active CV Template CSS (${templateLabel}) */\n${customCss}\n` : ""}
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;
}

function slugFile(raw: string, fallback: string): string {
  const s = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return s || fallback;
}

export async function renderMarkdownPdfBase64(params: {
  markdown: string;
  kind: "cv" | "cover_letter";
  format: "a4" | "letter";
  template?: string | null;
  company?: string;
  role?: string;
  dataRoot?: string;
  referenceCv?: string;
  embeddedLinks?: string[];
  candidateName?: string;
  cvPayload?: Record<string, unknown> | null;
}): Promise<ApplicationKitPdfOutput> {
  const { markdown, kind, format, template, company, role, referenceCv, embeddedLinks, candidateName, cvPayload } = params;
  const label = kind === "cv" ? "cv" : "cover-letter";
  const prefix = slugFile([company, role].filter(Boolean).join("-"), "application");
  const filename = `${prefix}-${label}.pdf`;

  // Dynamically load playwright from workspace or repo root without static webpack bundling
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const dataRoot = params.dataRoot || careerOpsRoot();
  const rawTpl = typeof template === "string" ? template.trim() : "";
  const effectiveOverride = !rawTpl || rawTpl.toLowerCase() === "default" ? undefined : rawTpl;
  let resolvedTemplate = "";
  let html = "";
  if (kind === "cover_letter") {
    const renderedCover = await renderCoverLetterTemplateHtml({
      codeRoot,
      dataRoot,
      templateOverride: effectiveOverride,
      markdown,
      company,
      role,
      referenceCv,
      embeddedLinks,
      candidateName,
    });
    resolvedTemplate = renderedCover.templateUsed;
    html = renderedCover.html;
  } else {
    const resolvedCv = await resolveTemplateByKind(codeRoot, dataRoot, "cv", effectiveOverride);
    resolvedTemplate = resolvedCv.relPath;
    let builtHtml = "";
    if (cvPayload && typeof cvPayload === "object" && !Array.isArray(cvPayload)) {
      const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), "co-cv-tpl-"));
      try {
        const { materializeTailoredCv } = await import("@/lib/cv-from-json.mjs");
        const userTplDir = fs.existsSync(/*turbopackIgnore: true*/ path.join(dataRoot, "data", "templates"))
          ? path.join(dataRoot, "data", "templates")
          : fs.existsSync(/*turbopackIgnore: true*/ path.join(dataRoot, "templates"))
            ? path.join(dataRoot, "templates")
            : undefined;
        const tplName = resolvedCv.absPath
          ? path.basename(resolvedCv.absPath).replace(/^cv-template\.?/, "").replace(/\.html$/, "") || "standard"
          : (effectiveOverride || undefined);
        const built = await materializeTailoredCv({
          envelope: { kind: "json", format, payload: cvPayload },
          coreRoot: codeRoot,
          dataRoot,
          cvTemplate: tplName,
          userTemplatesDir: userTplDir,
          htmlPath: path.join(scratchDir, "cv.html"),
          finalPdf: path.join(scratchDir, "cv.pdf"),
          ats: false,
          sourceCv: referenceCv || undefined,
          embeddedLinks: Array.isArray(embeddedLinks) ? embeddedLinks : undefined,
        });
        if (built?.ok && typeof built.html === "string" && built.html.trim()) {
          builtHtml = built.html;
        }
      } catch {}
      finally {
        try { fs.rmSync(scratchDir, { recursive: true, force: true }); } catch {}
      }
    }
    if (builtHtml) {
      html = builtHtml;
    } else {
      const renderedCv = await renderCvTemplateHtml({
        codeRoot,
        dataRoot,
        templateOverride: effectiveOverride,
        markdown,
        format,
        referenceCv,
        embeddedLinks,
        candidateName,
        title: filename,
      });
      resolvedTemplate = renderedCv.templateUsed;
      html = renderedCv.html;
    }
  }
  const candidates = [
    path.join(careerOpsRoot(), "node_modules", "playwright"),
    path.join(codeRoot, "node_modules", "playwright"),
    "playwright",
    "playwright-core",
  ];
  let pw: { chromium?: { launch: (opts: { headless: boolean }) => Promise<unknown> } } | null = null;
  for (const mod of candidates) {
    if (mod.startsWith("/") && !fs.existsSync(mod)) continue;
    try {
      pw = await import(/* webpackIgnore: true */ mod);
      if (pw?.chromium) break;
    } catch {
    }
  }
  if (!pw?.chromium) {
    throw new Error("Playwright Chromium tidak tersedia di server ini untuk merender PDF.");
  }

  const browser = (await pw.chromium.launch({ headless: true })) as {
    newPage: () => Promise<{
      setContent: (h: string, opts: { waitUntil: string }) => Promise<void>;
      pdf: (opts: { format: string; printBackground: boolean }) => Promise<Uint8Array>;
      close: () => Promise<void>;
    }>;
    close: () => Promise<void>;
  };
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const pdfBytes = await page.pdf({
      format: format === "letter" ? "Letter" : "A4",
      printBackground: true,
    });
    const buf = Buffer.from(pdfBytes);
    const pdfText = buf.toString("latin1");
    const pageMatches = pdfText.match(/\/Type\s*\/Page\b(?!s)/g);
    const pageCount = kind === "cv" ? Math.max(1, pageMatches ? pageMatches.length : 1) : undefined;
    await page.close();
    return {
      base64: buf.toString("base64"),
      filename,
      mimeType: "application/pdf",
      sizeBytes: buf.byteLength,
      ...(pageCount !== undefined ? { pageCount } : {}),
      ...(resolvedTemplate ? { templateUsed: resolvedTemplate } : {}),
    };
  } finally {
    await browser.close().catch(() => {});
  }
}
