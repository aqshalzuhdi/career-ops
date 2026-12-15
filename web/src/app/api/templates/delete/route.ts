import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import { assertSelectableTemplate } from "@/lib/template-gallery.mjs";
import { deleteTemplateMetadataFromMysql, templateRelPath } from "@/lib/template-mysql-sync";
import { deleteUserFileFromU3 } from "@/lib/u3-storage";
import { pushUserTextFileToMysql } from "@/lib/user-text-sync";
import { deleteTemplate } from "@/lib/template-files.mjs";
import { failure, manageContext, text } from "../manage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _POSTImpl(req: Request, username?: string) {
  const ctx = await manageContext(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const targetName = text(ctx.body.name);
    const oldAbsPath = await assertSelectableTemplate(ctx.codeRoot, targetName, ctx.kind, { userDir: ctx.userDir }).catch(() => null);
    await deleteTemplate(ctx.codeRoot, { kind: ctx.kind, name: targetName, userDir: ctx.userDir, profilePath: ctx.profilePath });
    if (username) {
      if (oldAbsPath) await deleteUserFileFromU3(username, templateRelPath(ctx.dataRoot, oldAbsPath));
      await deleteTemplateMetadataFromMysql(username, ctx.kind, targetName);
      await pushUserTextFileToMysql(username, templateRelPath(ctx.dataRoot, ctx.profilePath));
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POSTImpl(req as any, user?.username));
}
