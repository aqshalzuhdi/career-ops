import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import fs from "node:fs";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { atomicWriteWithBackup, resolveUserFileWriteTarget } from "@/lib/core/safe-write";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { readJsonObject } from "@/lib/json-body";
import { setDefaultTemplateInMysql, templateRelPath } from "@/lib/template-mysql-sync";
import { pushUserTextFileToMysql } from "@/lib/user-text-sync";
import { assertSelectableTemplate, parseKind, profileWithTemplate, userTemplatesDir } from "@/lib/template-gallery.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _POSTImpl(req: Request, username?: string) {
  const body = await readJsonObject<{ name?: unknown; kind?: unknown }>(req);
  if (!body) return NextResponse.json({ error: "bad json" }, { status: 400 });
  const name = typeof body.name === "string" ? body.name : "";
  const kind = parseKind(body.kind ?? "cv");
  if (!kind) return NextResponse.json({ error: "kind must be cv or cover" }, { status: 400 });

  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const root = careerOpsRoot();
  try {
    await assertSelectableTemplate(codeRoot, name, kind, { userDir: userTemplatesDir(root) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "unknown template" }, { status: 422 });
  }

  const file = getProfilePath(root);
  let source: string;
  try {
    source = fs.readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      return NextResponse.json({ error: "There is no config/profile.yml yet. Finish setup first, then choose a template." }, { status: 409 });
    }
    return NextResponse.json({ error: "config/profile.yml could not be read." }, { status: 500 });
  }
  try {
    atomicWriteWithBackup(resolveUserFileWriteTarget(file), profileWithTemplate(source, kind, name));
    if (username) {
      await pushUserTextFileToMysql(username, templateRelPath(root, file));
      await setDefaultTemplateInMysql(username, kind, name);
    }
  } catch (e) {

    return NextResponse.json({ error: e instanceof Error ? e.message : "write failed" }, { status: 409 });
  }
  return NextResponse.json({ ok: true, defaultName: name });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POSTImpl(req as any, user?.username));
}
