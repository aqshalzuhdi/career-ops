import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { readJsonObject } from "@/lib/json-body";
import { careerOpsRoot, readReport, userChildEnv } from "@/lib/career-ops";
import { loadStudio } from "@/lib/cv-studio/server";
import { callDirectAi, hasConfiguredAiKey } from "@/lib/direct-ai";
import { preparePromptWithPipeline } from "@/lib/ai-pipeline-runtime";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type RouteContext = { params: Promise<{ n: string }> };

function extractMarkdownSection(content: string, headingRe: RegExp): string {
  const lines = content.split(/\r?\n/);
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (start < 0) {
      if (headingRe.test(line)) start = i;
    } else if (/^##\s+/.test(line)) {
      end = i;
      break;
    }
  }
  return start < 0 ? "" : lines.slice(start, end).join("\n").trim();
}

function buildReportFocusContext(n: string): string {
  const content = readReport(n)?.content ?? "";
  if (!content.trim()) return "";
  const customization = extractMarkdownSection(content, /^##\s+(?:(?:Block\s+)?E[).:]?\s+)?Customization Plan\b/i);
  const matchWithCv = extractMarkdownSection(content, /^##\s+(?:(?:Block\s+)?B[).:]?\s+)?Match with CV\b/i);
  const gaps = extractMarkdownSection(content, /^##\s+(?:(?:Block\s+)?C[).:]?\s+)?(?:Gaps|Skill Gaps|Level\s*&\s*Strategy)\b/i);
  const machineSummary = extractMarkdownSection(content, /^##\s+Machine Summary\b/i);
  const parts = [
    customization ? `### Priority 1: E) Customization Plan\n${customization}` : "",
    matchWithCv ? `### Priority 2: B) Match with CV (focus on non-"Strong" rows)\n${matchWithCv}` : "",
    gaps ? `### Priority 3: Gaps & Strategy\n${gaps}` : "",
    machineSummary ? `### Machine Summary\n${machineSummary}` : "",
  ].filter(Boolean);
  if (parts.length > 0) return parts.join("\n\n").slice(0, 12000);
  return content.slice(0, 12000);
}

function readServerAppliedRecommendations(n: string): Array<{ section?: string; issue?: string; suggestion?: string }> {
  const safeN = String(n).replace(/[^0-9]/g, "");
  if (!safeN) return [];
  try {
    const p = path.join(careerOpsRoot(), "reports", ".applied-recs", `${safeN}.json`);
    if (!fs.existsSync(p)) return [];
    const data = JSON.parse(fs.readFileSync(p, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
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
    appliedRecommendations?: unknown;
    presetId?: unknown;
    promptId?: unknown;
  }>(req);
  const lang = body?.language === "en" ? "English" : "Bahasa Indonesia";
  const missing = Array.isArray(body?.missingKeywords) ? body.missingKeywords.filter((x): x is string => typeof x === "string") : [];
  const clientApplied = Array.isArray(body?.appliedRecommendations)
    ? body.appliedRecommendations.filter((x): x is { section?: string; issue?: string; suggestion?: string } => Boolean(x && typeof x === "object"))
    : [];
  const applied = clientApplied.length > 0 ? clientApplied : readServerAppliedRecommendations(n);

  const load = await loadStudio(n);
  if (!load.ok) return NextResponse.json({ error: load.reason }, { status: 404 });

  const reportFocus = buildReportFocusContext(n);
  const currentCv = typeof body?.currentCvMarkdown === "string" && body.currentCvMarkdown.trim()
    ? body.currentCvMarkdown.trim().slice(0, 6000)
    : formatStudioSections(load.doc.sections);
  const childEnv = userChildEnv(process.env);
  if (!hasConfiguredAiKey(childEnv)) {
    return NextResponse.json({ error: "API AI belum dikonfigurasi." }, { status: 400 });
  }

  const appliedBlock = applied.length > 0
    ? `Already applied recommendations (DO NOT repeat these; focus only on remaining items):\n${applied.map((a) => `- [${a.section || "Umum"}] ${a.suggestion || a.issue || ""}`).join("\n")}`
    : "";

  const rawPrompt = [
    `Analyze the tailored CV below strictly against the evaluation report sections provided. Write the response strictly in ${lang}.`,
    `Priority order for recommendations:`,
    `1. Actionable items in E) Customization Plan.`,
    `2. Rows in B) Match with CV whose match level is NOT "Strong" (e.g. Partial, Weak, Gap, Missing).`,
    `3. Gaps / soft_gaps / hard_stops listed in the report and missing keywords.`,
    `Never invent fake skills, employers, metrics, or degrees not supported by the current CV.`,
    `Return ONLY valid JSON with shape: {"summary":"...","items":[{"section":"...","issue":"...","suggestion":"..."}]} (max 5 items).`,
    missing.length ? `Missing keywords: ${missing.join(", ")}` : "",
    appliedBlock,
    currentCv ? `Current tailored CV in CV Studio:\n${currentCv}` : "No tailored CV content available.",
    reportFocus ? `Evaluation report context:\n${reportFocus}` : "No evaluation report context available.",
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
      appliedCount: applied.length,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Gagal menganalisis rekomendasi." }, { status: 502 });
  }
}

export async function GET(req: NextRequest, context: any) {
  return withApiAuth(req, async () => {
    const n = (await (context as RouteContext).params).n;
    return NextResponse.json({ applied: readServerAppliedRecommendations(n) });
  });
}

export async function POST(req: NextRequest, context: any) {
  return withApiAuth(req, (actor) => _POSTImpl(req as any, context, actor?.username || "local"));
}
