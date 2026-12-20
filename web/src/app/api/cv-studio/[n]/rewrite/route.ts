import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/json-body";
import { keywordsInText, loadStudio, missingDataFolderMessage, unsupportedRewriteClaims } from "@/lib/cv-studio/server";
import { runRewrite } from "@/lib/cv-studio/rewrite-run";
import { buildRewritePrompt, MAX_INSTRUCTION, parseRewrite } from "@/lib/cv-studio/rewrite.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 150;

type RouteContext = { params: Promise<{ n: string }> };

const MESSAGES = {
  "no-cli": "No AI CLI is set up. Choose one in Config, or edit the wording by hand.",
  unfenced: "This AI CLI cannot be limited to read-only access, so the rewrite did not run. Choose Claude, Codex or Grok in Config, or edit the wording by hand.",
  refused: "The AI CLI could not be started with read-only access, so nothing ran.",
  failed: "The AI CLI did not finish. Check that it is signed in, then try again.",
  "no-answer": "The AI CLI replied without a usable bullet. Try a different instruction.",
  unsupported: "The rewrite was discarded because it adds wording this bullet does not support:",
} as const;

async function _POSTImpl(req: Request, { params }: RouteContext, actorUsername = "local") {
  const n = (await params).n;
  const body = await readJsonObject<{ bulletId?: unknown; instruction?: unknown; cliId?: unknown; presetId?: unknown; promptId?: unknown; language?: unknown; customText?: unknown }>(req);
  if (!body || typeof body.bulletId !== "string" || typeof body.instruction !== "string" || typeof body.cliId !== "string") {
    return NextResponse.json({ error: "bulletId, instruction and cliId required" }, { status: 400 });
  }
  const instruction = body.instruction.trim().slice(0, MAX_INSTRUCTION);
  if (!instruction) return NextResponse.json({ error: "Say how the bullet should change." }, { status: 400 });
  const missing = missingDataFolderMessage();
  if (missing) return NextResponse.json({ error: missing }, { status: 400 });

  const load = await loadStudio(n);
  if (!load.ok) return NextResponse.json({ error: load.reason }, { status: 404 });
  const bullet = load.doc.sections.flatMap((s) => s.items.flatMap((i) => i.bullets)).find((b) => b.id === body.bulletId);
  const customText = typeof body.customText === "string" ? body.customText.trim() : "";
  if (!bullet && !customText) return NextResponse.json({ error: "unknown bullet" }, { status: 404 });
  const lang = body.language === "en" ? "English" : body.language === "id" ? "Bahasa Indonesia" : "";
  const instructionWithLang = lang ? `${instruction}\nOutput language: ${lang}.` : instruction;
  const baseText = bullet ? bullet.base : customText;
  const tailoredText = bullet ? bullet.tailored : customText;

  const run = await runRewrite(
    body.cliId,
    buildRewritePrompt({ instruction: instructionWithLang, base: baseText, tailored: tailoredText, keywords: load.doc.keywords }),
    {
      username: actorUsername,
      presetId: typeof body.presetId === "string" ? body.presetId : undefined,
      promptId: typeof body.promptId === "string" ? body.promptId : undefined,
      untrustedText: instruction,
      sourceText: [baseText, tailoredText].filter((t) => t !== null).join("\n"),
    },
  );
  if (!run.ok) {
    if (run.detail) console.error(`cv-studio rewrite ${run.reason}: ${run.detail}`);
    return NextResponse.json({ error: MESSAGES[run.reason] }, { status: 502 });
  }
  const text = parseRewrite(run.reply);
  if (!text) return NextResponse.json({ error: MESSAGES["no-answer"] }, { status: 422 });
  const check = await unsupportedRewriteClaims(text, [baseText, tailoredText].filter((t) => t !== null).join("\n"));
  if (check.claims.length) return NextResponse.json({ error: `${MESSAGES.unsupported} ${check.claims.join(", ")}.`, claims: check.claims }, { status: 422 });
  const warning = [run.warning, check.warning].filter((item) => item).join(" ") || null;
  return NextResponse.json({ text, keywords: (await keywordsInText(n, text)) ?? [], warning });
}

export async function POST(req: NextRequest, context: any) {
  return withApiAuth(req, (actor) => _POSTImpl(req as any, context, actor?.username || "local"));
}
