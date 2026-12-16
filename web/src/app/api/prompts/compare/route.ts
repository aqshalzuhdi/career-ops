import { NextResponse, type NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { userChildEnv } from "@/lib/career-ops";
import { callDirectAiWithUsage, hasConfiguredAiKey } from "@/lib/direct-ai";
import {
  checkAiSlop,
  humanizeAiText,
  runOptimizerDryRun,
  verifyGroundingAgainstSource,
  type AnnotationCategory,
  type PipelinePreset,
  type PresetSampleAnnotation,
  type PromptSlot,
} from "@/lib/ai-pipeline";
import {
  isValidPromptSlot,
  loadMasterPrompts,
  loadPipelinePresets,
  loadUserPromptConfig,
  type PromptTemplate,
} from "@/lib/prompt-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const DEFAULT_SAMPLE_CV = [
  "Raka Pratama - Backend Engineer (4 tahun pengalaman)",
  "- Mengembangkan layanan API pembayaran menggunakan Go, PostgreSQL, dan Redis untuk 120rb transaksi harian.",
  "- Memangkas waktu respons endpoint checkout dari 800ms menjadi 180ms melalui caching Redis dan optimasi query.",
  "- Berkolaborasi dengan tim Produk dan QA dalam rilis mingguan dengan uptime 99.95%.",
].join("\n");

const DEFAULT_SAMPLE_JD = [
  "Lowongan: Senior Backend Engineer (Fintech / Pembayaran)",
  "Kebutuhan: Pengalaman kuat dengan Go, Redis, dan sistem transaksi bervolume tinggi.",
  "Tanggung jawab: Menjaga keandalan API pembayaran, menurunkan latensi sistem, dan menyelaraskan SLA teknis lintas tim Produk dan QA.",
].join("\n");

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = String(raw || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  try {
    const p = JSON.parse(cleaned);
    if (p && typeof p === "object" && !Array.isArray(p)) return p as Record<string, unknown>;
  } catch {}
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first !== -1 && last > first) {
    try {
      const p = JSON.parse(cleaned.slice(first, last + 1));
      if (p && typeof p === "object" && !Array.isArray(p)) return p as Record<string, unknown>;
    } catch {}
  }
  return null;
}

function normalizeAnnotations(raw: unknown, excerpt: string): PresetSampleAnnotation[] {
  if (!Array.isArray(raw)) return [];
  const validCats = new Set<AnnotationCategory>(["fact", "keyword", "tone", "concise"]);
  const out: PresetSampleAnnotation[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const phrase = typeof rec.phrase === "string" ? rec.phrase.trim() : "";
    const reason = typeof rec.reason === "string" ? rec.reason.trim() : "";
    const rawCat = typeof rec.category === "string" ? rec.category.trim().toLowerCase() : "fact";
    const category: AnnotationCategory = validCats.has(rawCat as AnnotationCategory)
      ? (rawCat as AnnotationCategory)
      : "fact";
    if (phrase && reason && excerpt.toLowerCase().includes(phrase.toLowerCase())) {
      out.push({ phrase, category, reason });
    }
    if (out.length >= 5) break;
  }
  return out;
}

async function runPresetPreview(opts: {
  preset: PipelinePreset;
  template?: PromptTemplate;
  sampleCv: string;
  sampleJd: string;
  childEnv: NodeJS.ProcessEnv;
}) {
  const dry = await runOptimizerDryRun({
    text: opts.sampleJd,
    structuredJson: JSON.stringify({
      preset: opts.preset.name,
      slot: opts.template?.slot || "cover_letter",
      humanizeMode: opts.preset.humanizeMode || "off",
      enableH47: opts.preset.enableH47,
      enableGroundingCheck: opts.preset.enableGroundingCheck,
    }),
    preset: opts.preset,
  });

  const jdContext = dry.optimizedText || opts.sampleJd;
  const tplGuidance = opts.template
    ? `\nInstruksi Template (${opts.template.name}): ${opts.template.systemPrompt}`
    : "";

  const prompt = [
    "Buat contoh singkat output lamaran kerja (2-3 kalimat dalam Bahasa Indonesia) berdasarkan CV dan Lowongan berikut, lalu jelaskan alasan pemilihan kata/frasa kuncinya.",
    `Karakter Preset "${opts.preset.name}": ${opts.preset.description}`,
    `Mode Bahasa: ${opts.preset.humanizeMode === "auto_rewrite" ? "Luwes alami seperti manusia, bebas kata klise AI" : opts.preset.humanizeMode === "off" ? "Apa adanya tanpa penyaringan klise" : "Rapi dan langsung ke inti"}.`,
    opts.preset.enableGroundingCheck
      ? "Wajib hanya menggunakan fakta dan angka yang ada di CV sumber."
      : "Boleh merangkai narasi umum secara bebas.",
    tplGuidance,
    `CV SUMBER:\n${opts.sampleCv}`,
    `LOWONGAN:\n${jdContext}`,
    'Kembalikan HANYA JSON valid dengan format:\n{"summary":"ringkasan 1 kalimat gaya hasil","excerpt":"teks contoh output 2-3 kalimat","annotations":[{"phrase":"potongan frasa persis dari excerpt","category":"fact|keyword|tone|concise","reason":"alasan singkat kenapa memakai kata/kalimat ini"}]}',
  ]
    .filter(Boolean)
    .join("\n\n");

  const aiRes = await callDirectAiWithUsage(prompt, opts.childEnv, {
    temperature: opts.preset.temperature,
    maxTokens: 900,
  });

  const parsed = extractJsonObject(aiRes.text);
  let excerpt = typeof parsed?.excerpt === "string" && parsed.excerpt.trim()
    ? parsed.excerpt.trim()
    : aiRes.text.trim().slice(0, 500);
  const summary = typeof parsed?.summary === "string" && parsed.summary.trim()
    ? parsed.summary.trim()
    : opts.preset.description;

  if (opts.preset.humanizeMode && opts.preset.humanizeMode !== "off") {
    const humanized = await humanizeAiText({
      text: excerpt,
      preset: opts.preset,
      sourceCvText: opts.sampleCv,
      rewriteFn: async (rp) => {
        const r = await callDirectAiWithUsage(rp, opts.childEnv, {
          temperature: Math.min(opts.preset.temperature, 0.35),
          maxTokens: 600,
        });
        return r.text;
      },
    });
    excerpt = humanized.text;
  }

  const slop = checkAiSlop(excerpt);
  const grounding = verifyGroundingAgainstSource(excerpt, opts.sampleCv, "");
  const annotations = normalizeAnnotations(parsed?.annotations, excerpt);

  return {
    presetId: opts.preset.id,
    presetName: opts.preset.name,
    summary,
    excerpt,
    annotations,
    generatedAt: new Date().toISOString(),
    metrics: {
      rawTokens: dry.rawTokens,
      optimizedTokens: dry.optimizedTokens,
      savedTokens: dry.savedTokens,
      savedPercent: dry.savedPercent,
      slopScore: slop.slopScore,
      groundingScore: grounding.groundedScore,
    },
  };
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (actor) => {
      const username = actor?.username || "default";
      const childEnv = userChildEnv(process.env);
      if (!hasConfiguredAiKey(childEnv)) {
        return NextResponse.json(
          { error: "API key AI belum dikonfigurasi untuk menjalankan preview/perbandingan." },
          { status: 400 },
        );
      }

      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const mode = body.mode === "compare" ? "compare" : "preview";
      const sampleCv = typeof body.sampleCv === "string" && body.sampleCv.trim() ? body.sampleCv.trim() : DEFAULT_SAMPLE_CV;
      const sampleJd = typeof body.sampleJd === "string" && body.sampleJd.trim() ? body.sampleJd.trim() : DEFAULT_SAMPLE_JD;
      const slot: PromptSlot = typeof body.slot === "string" && isValidPromptSlot(body.slot) ? body.slot : "application_kit";
      const templateId = typeof body.templateId === "string" ? body.templateId.trim() : "";

      const [presets, masterTemplates, userCfg] = await Promise.all([
        loadPipelinePresets(),
        loadMasterPrompts(),
        loadUserPromptConfig(username),
      ]);

      const allTemplates = [...userCfg.templates, ...masterTemplates];
      const template = templateId
        ? allTemplates.find((t) => t.id === templateId)
        : allTemplates.find((t) => t.slot === slot && t.isDefault);

      if (mode === "preview") {
        const presetId = typeof body.presetId === "string" ? body.presetId.trim() : "";
        const basePreset = presets.find((p) => p.id === presetId) || presets.find((p) => p.isDefault) || presets[0];
        const presetOverride =
          body.presetOverride && typeof body.presetOverride === "object"
            ? ({ ...basePreset, ...(body.presetOverride as Partial<PipelinePreset>) } as PipelinePreset)
            : basePreset;

        const result = await runPresetPreview({
          preset: presetOverride,
          template,
          sampleCv,
          sampleJd,
          childEnv,
        });
        return NextResponse.json({ ok: true, preview: result });
      }

      const presetAId = typeof body.presetAId === "string" ? body.presetAId.trim() : "";
      const presetBId = typeof body.presetBId === "string" ? body.presetBId.trim() : "";
      const presetA = presets.find((p) => p.id === presetAId) || presets[0];
      const presetB = presets.find((p) => p.id === presetBId) || presets[1] || presets[0];

      const [left, right] = await Promise.all([
        runPresetPreview({ preset: presetA, template, sampleCv, sampleJd, childEnv }),
        runPresetPreview({ preset: presetB, template, sampleCv, sampleJd, childEnv }),
      ]);

      return NextResponse.json({ ok: true, left, right });
    },
    "setup.prompts.update",
  );
}
