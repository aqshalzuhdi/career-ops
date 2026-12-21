import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { careerOpsRoot } from "@/lib/career-ops";
import { deleteUserFileFromU3, pullUserFileFromU3, pushUserFileToU3 } from "@/lib/u3-storage";
import { cvUploadError, MAX_CV_SOURCE_CHARS } from "@/lib/cv/upload.mjs";
import { pdfTextWithLinks } from "@/lib/cv/pdf-text.mjs";
import {
  clearUploadedPipelineCvRef,
  findTailoredCvFile,
  isValidCvSource,
  readSavedPipelineCvRef,
  sanitizePipelineId,
  writeSavedPipelineCvRef,
} from "@/lib/pipeline-cv-ref";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function buildResponse(root: string, id: string, company?: string) {
  const saved = readSavedPipelineCvRef(root, id);
  const tailored = findTailoredCvFile(root, { reportNum: id, company });
  const hasUpload = Boolean(saved?.text?.trim());
  const effectiveSource =
    saved?.source === "upload" && hasUpload
      ? "upload"
      : saved?.source === "tailored_cv" && tailored
        ? "tailored_cv"
        : "cv_md";
  return {
    id,
    source: effectiveSource,
    hasTailoredCv: Boolean(tailored),
    tailoredCvFilename: tailored?.filename ?? null,
    uploaded: hasUpload
      ? {
          filename: saved?.filename ?? "lampiran-cv",
          updatedAt: saved?.updatedAt ?? null,
          chars: saved?.text?.length ?? 0,
        }
      : null,
  };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApiAuth(req, async (actor) => {
    const { id: rawId } = await context.params;
    const id = sanitizePipelineId(rawId);
    if (!id) return NextResponse.json({ error: "Invalid pipeline id" }, { status: 400 });
    const username = actor?.username?.trim();
    if (username) {
      await pullUserFileFromU3(username, `.career-ops-web/pipeline-cv-refs/${id}.json`).catch(() => undefined);
    }
    const company = req.nextUrl.searchParams.get("company") ?? undefined;
    return NextResponse.json(buildResponse(careerOpsRoot(), id, company));
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApiAuth(req, async (actor) => {
    const username = actor?.username?.trim();
    const { id: rawId } = await context.params;
    const id = sanitizePipelineId(rawId);
    if (!id) return NextResponse.json({ error: "Invalid pipeline id" }, { status: 400 });
    const root = careerOpsRoot();
    const contentType = req.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      const company = typeof form.get("company") === "string" ? String(form.get("company")) : undefined;
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "File CV wajib dipilih." }, { status: 400 });
      }
      const err = cvUploadError({ name: file.name, size: file.size });
      if (err) return NextResponse.json({ error: err }, { status: 400 });

      const lower = file.name.toLowerCase();
      let extracted = "";
      if (lower.endsWith(".pdf")) {
        const bytes = await file.arrayBuffer();
        const parsed = await pdfTextWithLinks(bytes);
        const linkBlock = parsed.links.length
          ? `\n\nEMBEDDED HYPERLINKS:\n${parsed.links.map((u) => `- ${u}`).join("\n")}`
          : "";
        extracted = `${parsed.text}${linkBlock}`.trim();
      } else if (lower.endsWith(".docx")) {
        return NextResponse.json(
          { error: "Format DOCX belum didukung langsung untuk lampiran evaluasi. Gunakan PDF teks, Markdown (.md), TXT, atau TeX." },
          { status: 400 },
        );
      } else {
        extracted = (await file.text()).trim();
      }

      if (!extracted) {
        return NextResponse.json({ error: "Isi teks CV tidak terbaca. Pastikan file bukan hasil scan gambar." }, { status: 400 });
      }

      writeSavedPipelineCvRef(root, {
        id,
        source: "upload",
        filename: file.name,
        text: extracted.slice(0, MAX_CV_SOURCE_CHARS),
        updatedAt: new Date().toISOString(),
      });
      if (username) {
        await pushUserFileToU3(username, `.career-ops-web/pipeline-cv-refs/${id}.json`).catch(() => undefined);
      }
      return NextResponse.json(buildResponse(root, id, company));
    }

    const body = (await req.json().catch(() => null)) as { source?: unknown; company?: string } | null;
    if (!body || !isValidCvSource(body.source)) {
      return NextResponse.json({ error: "Sumber referensi CV tidak valid." }, { status: 400 });
    }
    const existing = readSavedPipelineCvRef(root, id);
    if (body.source === "upload" && !existing?.text?.trim()) {
      return NextResponse.json({ error: "Belum ada file lampiran CV yang diunggah." }, { status: 400 });
    }
    writeSavedPipelineCvRef(root, {
      id,
      source: body.source,
      filename: existing?.filename,
      text: existing?.text,
      updatedAt: new Date().toISOString(),
    });
    if (username) {
      await pushUserFileToU3(username, `.career-ops-web/pipeline-cv-refs/${id}.json`).catch(() => undefined);
    }
    return NextResponse.json(buildResponse(root, id, body.company));
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApiAuth(req, async (actor) => {
    const { id: rawId } = await context.params;
    const id = sanitizePipelineId(rawId);
    if (!id) return NextResponse.json({ error: "Invalid pipeline id" }, { status: 400 });
    const root = careerOpsRoot();
    const updated = clearUploadedPipelineCvRef(root, id);
    const username = actor?.username?.trim();
    if (username) {
      const rel = `.career-ops-web/pipeline-cv-refs/${id}.json`;
      if (updated) {
        await pushUserFileToU3(username, rel).catch(() => undefined);
      } else {
        await deleteUserFileFromU3(username, rel).catch(() => undefined);
      }
    }
    return NextResponse.json(buildResponse(root, id));
  });
}
