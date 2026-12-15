import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { listTemplatesFromMysql, syncTemplateMetadataToMysql, userRootFromDataRoot } from "@/lib/template-mysql-sync";
import { pullUserFileFromU3, pushUserFileToU3, syncUserFilesWithU3 } from "@/lib/u3-storage";
import { assertSelectableTemplate, listTemplatesOfKind, parseKind, userTemplatesDir } from "@/lib/template-gallery.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _GETImpl(req: Request, username?: string) {
  const kind = parseKind(new URL(req.url).searchParams.get("kind") ?? "cv");
  if (!kind) return NextResponse.json({ error: "kind must be cv or cover" }, { status: 400 });

  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const root = careerOpsRoot();
  const userDir = userTemplatesDir(root);
  const userRoot = userRootFromDataRoot(root);

  if (username) {
    await syncUserFilesWithU3(username);
    const rows = await listTemplatesFromMysql(username, kind);
    for (const row of rows) {
      const localAbs = path.join(userRoot, row.rel_path);
      if (!fs.existsSync(localAbs)) {
        await pullUserFileFromU3(username, row.rel_path);
      }
    }
  }

  try {
    const result = await listTemplatesOfKind(codeRoot, kind, { profilePath: getProfilePath(root), userDir });
    if (username) {
      const existingRows = await listTemplatesFromMysql(username, kind);
      const existingNames = new Set(existingRows.map((r) => r.name));
      for (const t of result.templates) {
        if (t.layer !== "user") continue;
        if (!existingNames.has(t.name)) {
          const absPath = await assertSelectableTemplate(codeRoot, t.name, kind, { userDir }).catch(() => null);
          if (absPath) {
            const rel = path.relative(userRoot, absPath).replace(/\\/g, "/").replace(/^\/+/, "");
            await pushUserFileToU3(username, rel);
            await syncTemplateMetadataToMysql({
              username,
              kind,
              name: t.name,
              absPath,
              dataRoot: root,
              isDefault: t.isDefault,
            });
          }
        }
      }
    }
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "could not list templates" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, (user) => _GETImpl(req as any, user?.username));
}
