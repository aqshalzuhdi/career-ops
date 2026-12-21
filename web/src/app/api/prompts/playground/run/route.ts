import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import { userChildEnv } from "@/lib/career-ops";
import { callDirectAiWithUsage, hasConfiguredAiKeyAsync } from "@/lib/direct-ai";
import { runOptimizerDryRun } from "@/lib/ai-pipeline";
import { loadPipelinePresets } from "@/lib/prompt-store";
import {
  countDailyPlaygroundRuns,
  detectDuplicateRecommendations,
  estimateTokens,
  getPlaygroundProject,
  interpolatePlaygroundPrompt,
  isValidPlaygroundSlot,
  listPlaygroundPipelineJobs,
  loadPlaygroundPolicy,
  recordPlaygroundRun,
  updatePlaygroundProject,
  type PlaygroundRunSnapshot,
} from "@/lib/prompt-playground";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  return withApiAuth(req, async (actor) => {
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const isAdmin = hasPermission(actor, "admin.playground.execute");
    if (!hasPermission(actor, "prompts.playground.execute") && !isAdmin) {
      return NextResponse.json({ error: "Akses ditolak: butuh prompts.playground.execute" }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const policy = await loadPlaygroundPolicy();
    const projectId = typeof body.projectId === "string" ? body.projectId : "";
    const existing = projectId ? await getPlaygroundProject(projectId) : null;
    if (existing && existing.owner !== actor.username && !isAdmin) {
      return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
    }

    const slot = isValidPlaygroundSlot(body.slot)
      ? body.slot
      : existing?.slot || "tailored_cv";

    if (!isAdmin && !policy.allowedSlots.includes(slot)) {
      return NextResponse.json({ error: `Slot ${slot} tidak diizinkan oleh Admin.` }, { status: 403 });
    }

    if (!isAdmin && policy.dailyRunQuota > 0) {
      const used = await countDailyPlaygroundRuns(actor.username);
      if (used >= policy.dailyRunQuota) {
        return NextResponse.json(
          { error: `Kuota harian playground tercapai (${used}/${policy.dailyRunQuota}). Coba lagi besok.` },
          { status: 429 },
        );
      }
    }

    const systemPrompt =
      !isAdmin && !policy.allowSystemPromptEdit && existing
        ? existing.systemPrompt
        : typeof body.systemPrompt === "string"
          ? body.systemPrompt
          : existing?.systemPrompt || "";
    const userTemplate = typeof body.userTemplate === "string" ? body.userTemplate : existing?.userTemplate || "";
    const attachedPipelineId =
      typeof body.attachedPipelineId === "string" ? body.attachedPipelineId : existing?.attachedPipelineId || "";
    const manualJd = typeof body.manualJd === "string" ? body.manualJd : existing?.manualJd || "";
    const customCv = typeof body.customCv === "string" ? body.customCv : existing?.customCv || "";
    const modelOverride = typeof body.modelOverride === "string" ? body.modelOverride.trim() : existing?.modelOverride || "";
    const compareModel = typeof body.compareModel === "string" ? body.compareModel.trim() : "";
    const compareMode = body.compareMode === true && Boolean(compareModel);
    const presetId = typeof body.presetId === "string" ? body.presetId : existing?.presetId || "";

    const rawTemp = typeof body.temperature === "number" && Number.isFinite(body.temperature) ? body.temperature : existing?.temperature ?? 0.2;
    const rawMax = typeof body.maxTokens === "number" && Number.isFinite(body.maxTokens) ? body.maxTokens : existing?.maxTokens ?? 2048;
    const temperature = isAdmin ? Math.min(Math.max(rawTemp, 0), 2) : Math.min(Math.max(rawTemp, 0), policy.maxTemp);
    const maxTokens = isAdmin ? Math.min(Math.max(Math.round(rawMax), 256), 16384) : Math.min(Math.max(Math.round(rawMax), 256), policy.maxTokensCap);

    if (!isAdmin && policy.allowedModels.length > 0 && modelOverride && !policy.allowedModels.includes(modelOverride)) {
      return NextResponse.json({ error: `Model ${modelOverride} tidak termasuk daftar yang diizinkan Admin.` }, { status: 403 });
    }

    const jobs = listPlaygroundPipelineJobs();
    const matchedJob = attachedPipelineId ? jobs.find((j) => j.id === attachedPipelineId || j.n === attachedPipelineId) : undefined;
    const effectiveJd = (manualJd || matchedJob?.jd || "").trim();
    const effectiveCv = (customCv || matchedJob?.cvSnippet || "").trim();
    const vars = {
      cv_content: effectiveCv,
      job_description: effectiveJd,
      customization_plan: matchedJob?.customizationPlan || "",
      match_with_cv: matchedJob?.matchWithCv || "",
      company: matchedJob?.company || "",
      role: matchedJob?.role || "",
    };

    const userPrompt = interpolatePlaygroundPrompt(userTemplate, vars).trim();
    let finalPrompt = [
      systemPrompt.trim() ? `SYSTEM INSTRUCTIONS:\n${systemPrompt.trim()}` : "",
      userPrompt ? `USER PROMPT:\n${userPrompt}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    if (!finalPrompt) {
      return NextResponse.json({ error: "System prompt atau user prompt masih kosong." }, { status: 400 });
    }

    let guardrailBlocked = false;
    let guardrailReason: string | null = null;
    if (policy.requireGuardrails) {
      const presets = await loadPipelinePresets();
      const chosenPreset = presets.find((p) => p.id === presetId) || presets.find((p) => p.isDefault) || presets[0];
      if (chosenPreset) {
        const dry = await runOptimizerDryRun({ text: finalPrompt, preset: { ...chosenPreset, enableGuardrails: true } });
        if (dry.guardrailBlocked) {
          guardrailBlocked = true;
          guardrailReason = dry.guardrailReason || "Diblokir oleh guardrails kebijakan playground.";
          return NextResponse.json(
            { error: guardrailReason, guardrailBlocked: true, guardrailReason },
            { status: 400 },
          );
        }
        if (dry.optimizedText) {
          finalPrompt = dry.optimizedText;
        }
      }
    }

    const childEnv = userChildEnv(process.env);
    const hasKey = await hasConfiguredAiKeyAsync(childEnv);
    if (!hasKey) {
      return NextResponse.json(
        { error: "Belum ada API Key AI aktif. Atur di menu AI & Usage terlebih dahulu." },
        { status: 400 },
      );
    }

    const estimatedInputTokens = estimateTokens(finalPrompt);
    const t0 = Date.now();
    const primary = await callDirectAiWithUsage(finalPrompt, childEnv, {
      ...(modelOverride ? { modelOverride } : {}),
      temperature,
      maxTokens,
    });
    const latencyMs = Date.now() - t0;

    let compareOutputText: string | undefined;
    let compareLatencyMs: number | undefined;
    let compareTokens: number | undefined;
    if (compareMode) {
      const c0 = Date.now();
      const secondary = await callDirectAiWithUsage(finalPrompt, childEnv, {
        modelOverride: compareModel,
        temperature,
        maxTokens,
      });
      compareLatencyMs = Date.now() - c0;
      compareOutputText = secondary.text;
      compareTokens = secondary.usage.totalTokens;
    }

    const dupCheck = detectDuplicateRecommendations(primary.text, effectiveCv);
    const snapshot: PlaygroundRunSnapshot = {
      ts: new Date().toISOString(),
      model: primary.usage.model,
      provider: primary.usage.provider,
      inputTokens: primary.usage.inputTokens,
      outputTokens: primary.usage.outputTokens,
      totalTokens: primary.usage.totalTokens,
      costUsd: primary.usage.costUsd ?? 0,
      latencyMs,
      outputText: primary.text,
      ...(compareMode
        ? {
            compareOutputText,
            compareModel,
            compareTokens,
            compareLatencyMs,
          }
        : {}),
      duplicateTerms: dupCheck.duplicates,
      estimatedInputTokens,
      guardrailBlocked,
      guardrailReason,
    };

    await recordPlaygroundRun({
      owner: actor.username,
      projectId: existing?.id || "ad-hoc",
      slot,
      model: primary.usage.model,
      totalTokens: primary.usage.totalTokens + (compareTokens || 0),
      latencyMs: latencyMs + (compareLatencyMs || 0),
    });

    if (existing) {
      await updatePlaygroundProject(existing.id, actor.username, {
        lastRunSnapshot: snapshot,
      });
    }

    return NextResponse.json({
      snapshot,
      duplicateCheck: dupCheck,
      effectiveLimits: { maxTokens, temperature },
    });
  });
}
