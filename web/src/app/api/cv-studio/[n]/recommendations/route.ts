import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { readJsonObject } from "@/lib/json-body";
import { readReport, userChildEnv } from "@/lib/career-ops";
import { loadStudio } from "@/lib/cv-studio/server";
import { callDirectAi, hasConfiguredAiKey } from "@/lib/direct-ai";
import { preparePromptWithPipeline } from "@/lib/ai-pipeline-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type RouteContext = { params: Promise<{ n: string }> };

function findReportText(n: string): string {
  return readReport(n)?.content.slice(0, 6000) ?? "";
}

function formatStudioSections(sections: Array<{ title: string; items: Array<{ label: string; bullets: Array<{ tailored: string }> }> }>): string {
  const lines: string[] = [];
  for (const sec of sections) {
    lines.push(`## ${sec.title}`);
    for (const item of sec.items) {
      if (item.label) lines.push(`### ${item.label}`);
      for (const b of item.bullets) {
        if (b.tailored) lines.push(`- ${b.tailored}`);
      }
    }
  }
  return lines.join("\n").slice(0, 6000);
}

async function _POSTImpl(req: Request, { params }: RouteContext, actorUsername = "local") {
  const n = (await params).n;
  const body = await readJsonObject<{
    language?: unknown;
    currentCvMarkdown?: unknown;
    missingKeywords?: unknown;
    presetId?: unknown;
    promptId?: unknown;
  }>(req);
  const lang = body?.language === "en" ? "English" : "Bahasa Indonesia";
  const missing = Array.isArray(body?.missingKeywords) ? body.missingKeywords.filter((x): x is string => typeof x === "string") : [];

  const load = await loadStudio(n);
  if (!load.ok) return NextResponse.json({ error: load.reason }, { status: 404 });

  const reportText = findReportText(n);
  const currentCv = typeof body?.currentCvMarkdown === "string" && body.currentCvMarkdown.trim()
    ? body.currentCvMarkdown.trim().slice(0, 6000)
    : formatStudioSections(load.doc.sections);
  const childEnv = userChildEnv(process.env);
  if (!hasConfiguredAiKey(childEnv)) {
    return NextResponse.json({ error: "API AI belum dikonfigurasi." }, { status: 400 });
  }

  const rawPrompt = [
    `Analyze the tailored CV below against the evaluation report and missing keywords. Write the response strictly in ${lang}.`,
    `Return ONLY valid JSON with shape: {"summary":"...","items":[{"section":"...","issue":"...","suggestion":"..."}]} (max 5 items).`,
    missing.length ? `Missing keywords: ${missing.join(", ")}` : "",
    currentCv ? `Current tailored CV in CV Studio:\n${currentCv}` : "No tailored CV content available.",
    reportText ? `Evaluation report excerpt:\n${reportText}` : "No evaluation report excerpt available.",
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
    const reply = await callDirectAi(prepared.prompt, childEnv, { temperature: prepared.preset.temperature ?? 0.3 });
    const jsonMatch = reply.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return NextResponse.json({ summary: reply.trim().slice(0, 500), items: [] });
    }
    const parsed = JSON.parse(jsonMatch[0]) as { summary?: string; items?: Array<{ section?: string; issue?: string; suggestion?: string }> };
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .filter((item) => item && typeof item.suggestion === "string")
          .slice(0, 5)
          .map((item) => ({
            section: typeof item.section === "string" ? item.section : "Umum",
            issue: typeof item.issue === "string" ? item.issue : "",
            suggestion: String(item.suggestion),
          }))
      : [];
    return NextResponse.json({
      summary: typeof parsed.summary === "string" ? parsed.summary : "",
      items,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Gagal menganalisis rekomendasi." }, { status: 502 });
  }
}

export async function POST(req: NextRequest, context: any) {
  return withApiAuth(req, (actor) => _POSTImpl(req as any, context, actor?.username || "local"));
}
