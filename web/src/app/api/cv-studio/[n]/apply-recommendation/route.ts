import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { readJsonObject } from "@/lib/json-body";
import { careerOpsRoot, readReport, userChildEnv } from "@/lib/career-ops";
import { loadStudio } from "@/lib/cv-studio/server";
import { syncUserFilesWithU3 } from "@/lib/u3-storage";
import { callDirectAi, hasConfiguredAiKey } from "@/lib/direct-ai";
import { preparePromptWithPipeline } from "@/lib/ai-pipeline-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type RouteContext = { params: Promise<{ n: string }> };

function findReportText(n: string): string {
  return readReport(n)?.content.slice(0, 5000) ?? "";
}

async function _POSTImpl(req: Request, { params }: RouteContext, actorUsername = "local") {
  const n = (await params).n;
  const body = await readJsonObject<{
    recommendation?: { section?: unknown; issue?: unknown; suggestion?: unknown };
    language?: unknown;
    currentCvMarkdown?: unknown;
    sections?: unknown;
    missingKeywords?: unknown;
    presetId?: unknown;
    promptId?: unknown;
  }>(req);

  const rec = body?.recommendation;
  const recSection = typeof rec?.section === "string" ? rec.section.trim() : "";
  const recIssue = typeof rec?.issue === "string" ? rec.issue.trim() : "";
  const recSuggestion = typeof rec?.suggestion === "string" ? rec.suggestion.trim() : "";
  if (!recSuggestion) {
    return NextResponse.json({ error: "Rekomendasi tidak valid." }, { status: 400 });
  }

  const load = await loadStudio(n);
  if (!load.ok) return NextResponse.json({ error: load.reason }, { status: 404 });

  const childEnv = userChildEnv(process.env);
  if (!hasConfiguredAiKey(childEnv)) {
    return NextResponse.json({ error: "API AI belum dikonfigurasi." }, { status: 400 });
  }

  const lang = body?.language === "en" ? "English" : "Bahasa Indonesia";
  const reportText = findReportText(n);
  const currentCv = typeof body?.currentCvMarkdown === "string" ? body.currentCvMarkdown.slice(0, 6000) : "";
  const missing = Array.isArray(body?.missingKeywords) ? body.missingKeywords.filter((x): x is string => typeof x === "string") : [];

  const targetSummary = load.doc.sections.map((s) => ({
    id: s.id,
    title: s.title,
    kind: s.kind,
    items: s.items.map((i) => ({
      id: i.id,
      label: i.label,
      bullets: i.bullets.map((b) => ({ id: b.id, text: b.tailored.slice(0, 220) })),
    })),
  }));

  const rawPrompt = [
    `You are editing an existing tailored CV based on one evaluation recommendation.`,
    `Write any CV text and explanation strictly in ${lang}.`,
    `Only include facts supported by the current CV or clearly phrased improvements; never invent fake metrics, employers, or degrees.`,
    `Choose the single best edit target from the structure below and return ONLY valid JSON with shape:`,
    `{"action":"update_bullet"|"add_row"|"add_section_row","sectionId":"...","itemId":"...","bulletId":"...","sectionTitle":"...","text":"...","explanation":"..."}`,
    `Rules:`,
    `- Use "update_bullet" when improving an existing bullet/summary/skill row (provide exact bulletId, itemId, sectionId).`,
    `- Use "add_row" when adding a new line to an existing item (provide exact itemId, sectionId).`,
    `- Use "add_section_row" only if no matching section exists (provide sectionTitle).`,
    `Recommendation:\nSection: ${recSection || "Umum"}\nIssue: ${recIssue || "-"}\nSuggestion: ${recSuggestion}`,
    missing.length ? `Missing keywords: ${missing.join(", ")}` : "",
    reportText ? `Evaluation report / JD excerpt:\n${reportText}` : "",
    currentCv ? `Current CV in CV Studio:\n${currentCv}` : "",
    `Editable CV structure:\n${JSON.stringify(targetSummary).slice(0, 5000)}`,
  ].filter(Boolean).join("\n\n");

  const prepared = await preparePromptWithPipeline({
    username: actorUsername,
    slot: "cv_rewrite",
    rawPrompt,
    presetIdOverride: typeof body?.presetId === "string" ? body.presetId : undefined,
    templateIdOverride: typeof body?.promptId === "string" ? body.promptId : undefined,
  });

  if (prepared.guardrailBlocked) {
    return NextResponse.json({ error: prepared.guardrailReason || "Diblokir oleh guardrail." }, { status: 400 });
  }

  try {
    const reply = await callDirectAi(prepared.prompt, childEnv, { temperature: prepared.preset.temperature ?? 0.25 });
    const jsonMatch = reply.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return NextResponse.json({ error: "Format respons AI tidak valid." }, { status: 502 });
    }
    const parsed = JSON.parse(jsonMatch[0]) as {
      action?: string;
      sectionId?: string;
      itemId?: string;
      bulletId?: string;
      sectionTitle?: string;
      text?: string;
      explanation?: string;
    };
    const text = typeof parsed.text === "string" ? parsed.text.trim() : "";
    if (!text) {
      return NextResponse.json({ error: "AI tidak menghasilkan teks perubahan." }, { status: 422 });
    }
    const action = parsed.action === "update_bullet" || parsed.action === "add_row" || parsed.action === "add_section_row"
      ? parsed.action
      : "add_section_row";
    try {
      const safeN = String(n).replace(/[^0-9]/g, "");
      if (safeN) {
        const dir = path.join(careerOpsRoot(), "reports", ".applied-recs");
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, `${safeN}.json`);
        const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
        const list = Array.isArray(prev) ? prev : [];
        const key = `${recSection}|${recSuggestion}`.toLowerCase();
        if (!list.some((x: { section?: string; suggestion?: string }) => `${x.section || ""}|${x.suggestion || ""}`.toLowerCase() === key)) {
          list.push({
            section: recSection || "Umum",
            issue: recIssue,
            suggestion: recSuggestion,
            appliedAt: new Date().toISOString(),
          });
          fs.writeFileSync(file, JSON.stringify(list.slice(-30), null, 2), "utf8");
          if (actorUsername) void syncUserFilesWithU3(actorUsername, { force: true }).catch(() => undefined);
        }
      }
    } catch {}
    return NextResponse.json({
      action,
      sectionId: typeof parsed.sectionId === "string" ? parsed.sectionId : "",
      itemId: typeof parsed.itemId === "string" ? parsed.itemId : "",
      bulletId: typeof parsed.bulletId === "string" ? parsed.bulletId : "",
      sectionTitle: typeof parsed.sectionTitle === "string" && parsed.sectionTitle.trim() ? parsed.sectionTitle.trim() : (recSection || "Catatan Tambahan"),
      text,
      explanation: typeof parsed.explanation === "string" ? parsed.explanation.trim() : "",
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Gagal menerapkan rekomendasi." }, { status: 502 });
  }
}

export async function POST(req: NextRequest, context: any) {
  return withApiAuth(req, (actor) => _POSTImpl(req as any, context, actor?.username || "local"));
}
