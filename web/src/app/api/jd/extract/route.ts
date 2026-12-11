import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { extractJdFile } from "@/lib/jd-extract.mjs";
import { jdUploadError, MAX_JD_UPLOAD_BYTES } from "@/lib/jd-upload.mjs";
import { readBytesUpTo } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = MAX_JD_UPLOAD_BYTES + 64 * 1024;
const UNREADABLE = "That file could not be read. Paste the posting text instead.";
const BAD_UPLOAD = "That upload could not be read. Choose the file again, or paste the posting text.";

async function _POSTImpl(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\b/i.test(type)) return Response.json({ error: BAD_UPLOAD }, { status: 400 });
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return tooLarge();

  let file: FormDataEntryValue | null;
  try {
    const body = await readBytesUpTo(req, MAX_BODY_BYTES);
    if (body === null) return tooLarge();
    const form = await new Response(body as BodyInit, { headers: { "content-type": type } }).formData();
    const files = form.getAll("file");
    if (files.length !== 1) return Response.json({ error: "Choose one file." }, { status: 400 });
    file = files[0];
  } catch {
    return Response.json({ error: BAD_UPLOAD }, { status: 400 });
  }
  if (!(file instanceof File)) return Response.json({ error: "Choose one file." }, { status: 400 });
  const refused = jdUploadError(file);
  if (refused) return Response.json({ error: refused }, { status: file.size > MAX_JD_UPLOAD_BYTES ? 413 : 400 });

  try {
    const extracted = await extractJdFile(new Uint8Array(await file.arrayBuffer()), file.name);
    if (!extracted.ok) return Response.json({ error: extracted.error }, { status: 400 });
    return Response.json({ ok: true, text: extracted.text });
  } catch {

    return Response.json({ error: UNREADABLE }, { status: 400 });
  }
}

function tooLarge() {
  return Response.json({ error: "That file is larger than 10 MB. Choose the job description itself, or paste the text." }, { status: 413 });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
