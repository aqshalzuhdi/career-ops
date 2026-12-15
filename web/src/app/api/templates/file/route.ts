import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { syncTemplateMetadataToMysql, templateRelPath } from "@/lib/template-mysql-sync";
import { pushUserFileToU3 } from "@/lib/u3-storage";
import { parseKind, userTemplatesDir } from "@/lib/template-gallery.mjs";
import { assertVersionUnchanged, checkTemplateEdit, MAX_TEMPLATE_BYTES, readUserTemplate } from "@/lib/template-edit.mjs";
import { readJsonObject } from "@/lib/json-body";
import { failure, text } from "../manage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function where() {
  return { codeRoot: resolveCodeRoot(process.cwd(), process.env), userDir: userTemplatesDir(careerOpsRoot()) };
}

async function _GETImpl(req: Request) {
  const params = new URL(req.url).searchParams;
  const kind = parseKind(params.get("kind") ?? "cv");
  if (!kind) return NextResponse.json({ error: "kind must be cv or cover" }, { status: 400 });
  const { codeRoot, userDir } = where();
  try {
    return NextResponse.json(await readUserTemplate(codeRoot, { kind, name: params.get("name") ?? "", userDir }));
  } catch (e) {
    return failure(e);
  }
}

const MAX_BODY_BYTES = 4 * MAX_TEMPLATE_BYTES + 64 * 1024;

async function _PUTImpl(req: Request, username?: string) {
  const body = await readJsonObject(req, { maxBytes: MAX_BODY_BYTES });
  if (!body) return NextResponse.json({ error: "bad json" }, { status: 400 });
  const kind = parseKind(body.kind ?? "cv");
  if (!kind) return NextResponse.json({ error: "kind must be cv or cover" }, { status: 400 });
  const { codeRoot, userDir } = where();
  try {
    const checked = await checkTemplateEdit(codeRoot, { kind, name: text(body.name), text: text(body.text), version: text(body.version), userDir });

    assertVersionUnchanged(checked.path, text(body.version));
    atomicWriteWithBackup(checked.path, text(body.text));
    if (username) {
      const dataRoot = careerOpsRoot();
      await pushUserFileToU3(username, templateRelPath(dataRoot, checked.path));
      await syncTemplateMetadataToMysql({
        username,
        kind,
        name: text(body.name),
        absPath: checked.path,
        dataRoot,
      });
    }
    return NextResponse.json({ ok: true, version: checked.version });
  } catch (e) {
    return failure(e);
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl(req as any));
}

export async function PUT(req: NextRequest) {
  return withApiAuth(req, (user) => _PUTImpl(req as any, user?.username));
}
