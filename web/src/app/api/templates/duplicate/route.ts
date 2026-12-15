import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import { assertSelectableTemplate } from "@/lib/template-gallery.mjs";
import { syncTemplateMetadataToMysql, templateRelPath } from "@/lib/template-mysql-sync";
import { pushUserFileToU3 } from "@/lib/u3-storage";
import { duplicateTemplate } from "@/lib/template-files.mjs";
import { failure, manageContext, text } from "../manage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _POSTImpl(req: Request, username?: string) {
  const ctx = await manageContext(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const created = await duplicateTemplate(ctx.codeRoot, { kind: ctx.kind, from: text(ctx.body.from), name: text(ctx.body.name), userDir: ctx.userDir });
    if (username) {
      const absPath = await assertSelectableTemplate(ctx.codeRoot, created.name, ctx.kind, { userDir: ctx.userDir });
      await pushUserFileToU3(username, templateRelPath(ctx.dataRoot, absPath));
      await syncTemplateMetadataToMysql({
        username,
        kind: ctx.kind,
        name: created.name,
        absPath,
        dataRoot: ctx.dataRoot,
        isDefault: false,
      });
    }
    return NextResponse.json({ ok: true, ...created });
  } catch (e) {
    return failure(e);
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POSTImpl(req as any, user?.username));
}
