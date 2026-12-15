import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import fs from "node:fs";
import { atomicWriteWithBackup, resolveUserFileWriteTarget } from "@/lib/core/safe-write";
import { assertSelectableTemplate, profileWithTemplate } from "@/lib/template-gallery.mjs";
import { deleteTemplateMetadataFromMysql, syncTemplateMetadataToMysql, templateRelPath } from "@/lib/template-mysql-sync";
import { deleteUserFileFromU3, pushUserFileToU3 } from "@/lib/u3-storage";
import { pushUserTextFileToMysql } from "@/lib/user-text-sync";
import { renameTemplateAndFollow } from "@/lib/template-files.mjs";
import { failure, manageContext, text } from "../manage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _POSTImpl(req: Request, username?: string) {
  const ctx = await manageContext(req);
  if (ctx instanceof NextResponse) return ctx;
  const name = text(ctx.body.name);
  const to = text(ctx.body.to);
  try {
    const oldAbsPath = await assertSelectableTemplate(ctx.codeRoot, name, ctx.kind, { userDir: ctx.userDir }).catch(() => null);
    const { wasDefault } = await renameTemplateAndFollow(ctx.codeRoot, { kind: ctx.kind, name, to, userDir: ctx.userDir, profilePath: ctx.profilePath }, () => {
      const profile = resolveUserFileWriteTarget(ctx.profilePath);
      atomicWriteWithBackup(profile, profileWithTemplate(fs.readFileSync(profile, "utf8"), ctx.kind, to));
    });
    if (username) {
      const newAbsPath = await assertSelectableTemplate(ctx.codeRoot, to, ctx.kind, { userDir: ctx.userDir });
      await pushUserFileToU3(username, templateRelPath(ctx.dataRoot, newAbsPath));
      if (oldAbsPath) await deleteUserFileFromU3(username, templateRelPath(ctx.dataRoot, oldAbsPath));
      await deleteTemplateMetadataFromMysql(username, ctx.kind, name);
      await syncTemplateMetadataToMysql({
        username,
        kind: ctx.kind,
        name: to,
        absPath: newAbsPath,
        dataRoot: ctx.dataRoot,
        isDefault: wasDefault,
      });
      if (wasDefault) await pushUserTextFileToMysql(username, templateRelPath(ctx.dataRoot, ctx.profilePath));
    }
    return NextResponse.json({ ok: true, name: to, wasDefault });
  } catch (e) {
    return failure(e);
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POSTImpl(req as any, user?.username));
}
