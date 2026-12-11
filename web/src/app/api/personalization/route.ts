import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { pathToFileURL } from "node:url";
import { careerOpsRoot, rootScript } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { coercePersonalization, SECTIONS } from "@/lib/personalization.mjs";
import { readPersonalizationState, savePersonalization, UnsureProfileParseError } from "@/lib/personalization-file.mjs";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const codeRoot = () => resolveCodeRoot(process.cwd(), process.env);

function failure(e: unknown): Response {
  if (e instanceof UnsureProfileParseError) return Response.json({ error: e.message, code: e.code }, { status: 409 });
  return Response.json({ error: e instanceof Error ? e.message : "personalization unavailable" }, { status: 500 });
}

async function corePersonalization() {
  return import(/* webpackIgnore: true */ pathToFileURL(rootScript("lib/personalization")).href);
}

async function _GETImpl() {
  try {
    const core = await corePersonalization();
    return Response.json(readPersonalizationState(careerOpsRoot(), codeRoot(), core));
  } catch (e) {
    return failure(e);
  }
}

async function _POSTImpl(req: Request) {
  const body = await readJsonObject<Record<string, unknown>>(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });
  const patch = coercePersonalization(body) as Record<string, unknown>;
  if (Object.keys(patch).length === 0) return Response.json({ error: "nothing to write" }, { status: 400 });

  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1" || body.dryRun === true;

  try {
    const core = await corePersonalization();
    const { ids, merged } = savePersonalization({ dataRoot: careerOpsRoot(), codeRoot: codeRoot(), patch, dryRun, write: atomicWriteWithBackup, core });
    if (dryRun) return Response.json({ ok: true, dryRun: true, sections: ids, preview: merged });
    const labels = SECTIONS.filter((s) => ids.includes(s.id)).map((s) => s.heading.replace(/^## Your /, ""));
    return Response.json({ ok: true, sections: ids, labels });
  } catch (e) {
    return failure(e);
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
