import { z } from "zod";
import {
  checkAiSlop,
  encodeStructuredForPrompt,
  humanizeAiText,
  runOptimizerDryRun,
  validateWithZodAndRetry,
  verifyGroundingAgainstSource,
  type AiSlopCheckResult,
  type GroundingVerificationResult,
  type PipelinePreset,
  type PromptSlot,
} from "./ai-pipeline";
import {
  resolveEffectivePromptAndPreset,
  type PromptTemplate,
} from "./prompt-store";
import { recordPipelineTelemetry, updateLatestPipelineTelemetry } from "./pipeline-telemetry";

export interface PreparedPipelinePrompt {
  prompt: string;
  template: PromptTemplate;
  preset: PipelinePreset;
  guardrailBlocked: boolean;
  guardrailReason: string | null;
  rawTokens: number;
  optimizedTokens: number;
  savedTokens: number;
  savedPercent: number;
}

export async function preparePromptWithPipeline(opts: {
  username: string;
  slot: PromptSlot;
  rawPrompt: string;
  untrustedText?: string;
  structuredData?: unknown;
  variables?: Record<string, string>;
  presetIdOverride?: string;
  templateIdOverride?: string;
}): Promise<PreparedPipelinePrompt> {
  const { template, preset } = await resolveEffectivePromptAndPreset(opts.username, opts.slot, {
    presetId: opts.presetIdOverride,
    templateId: opts.templateIdOverride,
  });

  const dry = await runOptimizerDryRun({
    text: opts.untrustedText || "",
    structuredJson: opts.structuredData !== undefined ? JSON.stringify(opts.structuredData) : undefined,
    preset,
  });

  if (dry.guardrailBlocked) {
    await recordPipelineTelemetry({
      ts: new Date().toISOString(),
      username: opts.username || "local",
      slot: opts.slot,
      presetId: preset.id,
      templateId: template.id,
      rawTokens: dry.rawTokens,
      optimizedTokens: dry.optimizedTokens,
      savedTokens: 0,
      savedPercent: 0,
      guardrailBlocked: true,
    });
    return {
      prompt: opts.rawPrompt,
      template,
      preset,
      guardrailBlocked: true,
      guardrailReason: dry.guardrailReason || "Input diblokir oleh Guardrails.",
      rawTokens: dry.rawTokens,
      optimizedTokens: dry.optimizedTokens,
      savedTokens: dry.savedTokens,
      savedPercent: dry.savedPercent,
    };
  }

  let guidanceUser = template.userPromptTemplate || "";
  if (opts.variables) {
    for (const [k, v] of Object.entries(opts.variables)) {
      guidanceUser = guidanceUser.replaceAll(`{{${k}}}`, v);
    }
  }

  const guidanceParts = [
    template.systemPrompt ? `[PROMPT TEMPLATE: ${template.name}]\n${template.systemPrompt}` : "",
    guidanceUser.trim() ? `[PROMPT GUIDANCE]\n${guidanceUser.trim()}` : "",
    dry.toonPreview ? `[STRUCTURED CONTEXT (TOON)]\n${dry.toonPreview}` : "",
    preset.enableH47 && opts.untrustedText && dry.optimizedText && dry.optimizedText !== opts.untrustedText
      ? `[CONDENSED TARGET CONTEXT (H47 ${preset.h47Level})]\n${dry.optimizedText}`
      : "",
  ].filter(Boolean);

  const effectivePrompt = guidanceParts.length > 0
    ? `${guidanceParts.join("\n\n")}\n\n${opts.rawPrompt}`
    : opts.rawPrompt;

  await recordPipelineTelemetry({
    ts: new Date().toISOString(),
    username: opts.username || "local",
    slot: opts.slot,
    presetId: preset.id,
    templateId: template.id,
    rawTokens: dry.rawTokens,
    optimizedTokens: dry.optimizedTokens,
    savedTokens: dry.savedTokens,
    savedPercent: dry.savedPercent,
    guardrailBlocked: false,
  });

  return {
    prompt: effectivePrompt,
    template,
    preset,
    guardrailBlocked: false,
    guardrailReason: null,
    rawTokens: dry.rawTokens,
    optimizedTokens: dry.optimizedTokens,
    savedTokens: dry.savedTokens,
    savedPercent: dry.savedPercent,
  };
}

export const ApplicationKitOutputSchema = z
  .object({
    company: z.string().optional(),
    role: z.string().optional(),
    fitSummary: z.string().optional(),
    matchScore: z.union([z.number(), z.string()]).optional(),
    gaps: z.array(z.unknown()).optional(),
    answers: z.array(z.unknown()).optional(),
    coverLetter: z.string().optional(),
    tailoredCvMarkdown: z.string().optional(),
    cvPayload: z.record(z.string(), z.unknown()).optional(),
    outreach: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();

export const ApplicationKitRequiredCvSchema = ApplicationKitOutputSchema.extend({
  cvPayload: z
    .record(z.string(), z.unknown())
    .refine((obj) => Object.keys(obj).length > 0 && Boolean(obj.candidate || obj.sections || obj.experience), {
      message: "cvPayload wajib berupa objek terstruktur (memuat candidate/sections/experience) saat generate CV",
    }),
});

export type ApplicationKitParsed = z.infer<typeof ApplicationKitOutputSchema>;

function extractJsonSlice(raw: string): string {
  const cleaned = String(raw || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first !== -1 && last > first) {
    return cleaned.slice(first, last + 1);
  }
  return cleaned;
}

export interface FinalizedKitResult {
  data: ApplicationKitParsed | null;
  zodAttempts: number;
  zodError?: string;
  grounding?: GroundingVerificationResult;
  slopSummary?: {
    coverLetter?: AiSlopCheckResult;
    coldEmail?: AiSlopCheckResult;
    rewrittenFields: string[];
  };
}

export async function finalizeApplicationKitJson(opts: {
  rawText: string;
  preset: PipelinePreset;
  sourceCvText: string;
  sourceProfileText?: string;
  username?: string;
  slot?: PromptSlot;
  requireCvPayload?: boolean;
  retryFn?: (repairPrompt: string) => Promise<string>;
  rewriteFn?: (prompt: string) => Promise<string>;
}): Promise<FinalizedKitResult> {
  let parsedData: ApplicationKitParsed | null = null;
  let zodAttempts = 1;
  let zodError: string | undefined;

  const candidateJson = extractJsonSlice(opts.rawText);

  const activeSchema = opts.requireCvPayload ? ApplicationKitRequiredCvSchema : ApplicationKitOutputSchema;

  if (opts.preset.enableZodRetry) {
    const zRes = await validateWithZodAndRetry({
      schema: activeSchema,
      initialRaw: candidateJson,
      retryFn: opts.retryFn,
      maxRetries: opts.preset.maxRetries,
    });
    zodAttempts = zRes.attempts;
    if (zRes.ok) {
      parsedData = zRes.data;
    } else {
      zodError = zRes.error;
    }
  } else {
    try {
      const obj = JSON.parse(candidateJson);
      const parsed = activeSchema.safeParse(obj);
      if (parsed.success) {
        parsedData = parsed.data as ApplicationKitParsed;
      } else {
        zodError = parsed.error.issues.map((i) => `${i.path.join(".") || "root"}: ${i.message}`).join("; ");
      }
    } catch (err) {
      zodError = err instanceof Error ? err.message : "JSON tidak valid";
    }
  }

  if (!parsedData) {
    return { data: null, zodAttempts, zodError };
  }

  const rewrittenFields: string[] = [];
  let coverSlop: AiSlopCheckResult | undefined;
  let coldEmailSlop: AiSlopCheckResult | undefined;

  if (opts.preset.humanizeMode && opts.preset.humanizeMode !== "off") {
    if (typeof parsedData.coverLetter === "string" && parsedData.coverLetter.trim()) {
      const hCover = await humanizeAiText({
        text: parsedData.coverLetter,
        preset: opts.preset,
        sourceCvText: opts.sourceCvText,
        rewriteFn: opts.rewriteFn,
      });
      parsedData.coverLetter = hCover.text;
      coverSlop = hCover.slopAfter;
      if (hCover.rewritten) rewrittenFields.push("coverLetter");
    }

    if (parsedData.outreach && typeof parsedData.outreach === "object") {
      const outreach = { ...parsedData.outreach };
      const textKeys = [
        "linkedinRecruiterNote",
        "linkedinHiringManagerMessage",
        "referralRequestMessage",
        "hiringManagerColdEmail",
        "postApplicationEmail",
      ];
      for (const key of textKeys) {
        const val = outreach[key];
        if (typeof val === "string" && val.trim()) {
          const hOut = await humanizeAiText({
            text: val,
            preset: opts.preset,
            sourceCvText: opts.sourceCvText,
            rewriteFn: opts.rewriteFn,
          });
          outreach[key] = hOut.text;
          if (key === "hiringManagerColdEmail") coldEmailSlop = hOut.slopAfter;
          if (hOut.rewritten) rewrittenFields.push(`outreach.${key}`);
        }
      }
      parsedData.outreach = outreach;
    }
  } else if (typeof parsedData.coverLetter === "string" && parsedData.coverLetter.trim()) {
    coverSlop = checkAiSlop(parsedData.coverLetter);
  }

  let grounding: GroundingVerificationResult | undefined;
  if (opts.preset.enableGroundingCheck) {
    const checkTarget = [
      typeof parsedData.tailoredCvMarkdown === "string" ? parsedData.tailoredCvMarkdown : "",
      typeof parsedData.coverLetter === "string" ? parsedData.coverLetter : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    if (checkTarget) {
      grounding = verifyGroundingAgainstSource(checkTarget, opts.sourceCvText, opts.sourceProfileText || "");
    }
  }

  const slopScores = [coverSlop?.slopScore, coldEmailSlop?.slopScore].filter((n): n is number => typeof n === "number");
  const avgSlop = slopScores.length ? Math.round(slopScores.reduce((a, b) => a + b, 0) / slopScores.length) : undefined;
  if (opts.username && opts.slot && (grounding || avgSlop !== undefined || rewrittenFields.length > 0)) {
    await updateLatestPipelineTelemetry(opts.username, opts.slot, {
      groundingScore: grounding?.groundedScore,
      slopScore: avgSlop,
      rewrittenFields,
    });
  }

  return {
    data: parsedData,
    zodAttempts,
    grounding,
    slopSummary: {
      coverLetter: coverSlop,
      coldEmail: coldEmailSlop,
      rewrittenFields,
    },
  };
}

export { encodeStructuredForPrompt };
