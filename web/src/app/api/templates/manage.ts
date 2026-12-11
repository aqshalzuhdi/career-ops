import { NextResponse } from "next/server";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { readJsonObject } from "@/lib/json-body";
import { parseKind, userTemplatesDir } from "@/lib/template-gallery.mjs";
import { TemplateRefusal } from "@/lib/template-refusal.mjs";

export type ManageContext = {
  kind: "cv" | "cover";
  body: Record<string, unknown>;
  codeRoot: string;
  userDir: string;
  profilePath: string;
  dataRoot: string;
};

export async function manageContext(req: Request): Promise<ManageContext | NextResponse> {
  const body = await readJsonObject(req);
  if (!body) return NextResponse.json({ error: "bad json" }, { status: 400 });
  const kind = parseKind(body.kind ?? "cv");
  if (!kind) return NextResponse.json({ error: "kind must be cv or cover" }, { status: 400 });
  const dataRoot = careerOpsRoot();
  return {
    kind,
    body,
    codeRoot: resolveCodeRoot(process.cwd(), process.env),
    userDir: userTemplatesDir(dataRoot),
    profilePath: getProfilePath(dataRoot),
    dataRoot,
  };
}

export const text = (v: unknown) => (typeof v === "string" ? v : "");

export function failure(e: unknown): NextResponse {
  if (e instanceof TemplateRefusal) {

    if (e.cause) console.error("[templates]", e.cause);
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
  console.error("[templates]", e);
  return NextResponse.json({ error: "Could not complete that." }, { status: 500 });
}
