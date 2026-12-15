import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { readJsonObject } from "@/lib/json-body";
import { MAX_TEMPLATE_BYTES } from "@/lib/template-edit.mjs";
import { parseKind, assertSelectableTemplate, renderTemplatePreview, renderTemplatePreviewFromText, userTemplatesDir, withPreviewCsp } from "@/lib/template-gallery.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _GETImpl(req: Request) {
  const params = new URL(req.url).searchParams;
  const name = params.get("name") ?? "";
  const kind = parseKind(params.get("kind") ?? "cv");
  if (!kind) return Response.json({ error: "kind must be cv or cover" }, { status: 400 });
  const root = resolveCodeRoot(process.cwd(), process.env);
  const userDir = userTemplatesDir(careerOpsRoot());
  try {
    await assertSelectableTemplate(root, name, kind, { userDir });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "unknown template" }, { status: 404 });
  }
  try {
    return new Response(withPreviewCsp(await renderTemplatePreview(root, name, kind, { userDir })), {
      headers: {
        "content-type": "text/html; charset=utf-8",

        "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:",
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "could not render the preview" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl(req as any));
}

async function _POSTImpl(req: Request) {
  const body = await readJsonObject(req, { maxBytes: 4 * MAX_TEMPLATE_BYTES + 64 * 1024 });
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });
  const kind = parseKind(body.kind ?? "cv");
  if (!kind) return Response.json({ error: "kind must be cv or cover" }, { status: 400 });
  const text = typeof body.text === "string" ? body.text : "";
  if (!text.trim()) return Response.json({ error: "Template HTML cannot be empty." }, { status: 400 });
  const root = resolveCodeRoot(process.cwd(), process.env);
  try {
    const rendered = await renderTemplatePreviewFromText(root, text, kind);
    return Response.json({ html: withPreviewCsp(rendered) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "could not render the preview" }, { status: 422 });
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
