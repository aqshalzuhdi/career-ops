import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { syncUserFilesWithU3 } from "@/lib/u3-storage";
import { listTemplatesOfKind, parseKind, userTemplatesDir } from "@/lib/template-gallery.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _GETImpl(req: Request, username?: string) {
  if (username) await syncUserFilesWithU3(username);
  const kind = parseKind(new URL(req.url).searchParams.get("kind") ?? "cv");
  if (!kind) return NextResponse.json({ error: "kind must be cv or cover" }, { status: 400 });

  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const root = careerOpsRoot();
  try {
    return NextResponse.json(await listTemplatesOfKind(codeRoot, kind, { profilePath: getProfilePath(root), userDir: userTemplatesDir(root) }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "could not list templates" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, (user) => _GETImpl(req as any, user?.username));
}
