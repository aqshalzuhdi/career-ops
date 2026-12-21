import { NextResponse, type NextRequest } from "next/server";
import { hasPermission, loadMasterConfig } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import { loadMasterPrompts, loadPipelinePresets, loadUserPromptConfig } from "@/lib/prompt-store";
import { loadUserCustomModelsAsync } from "@/lib/user-ai-models";
import {
  countDailyPlaygroundRuns,
  createPlaygroundProject,
  isValidPlaygroundSlot,
  listPlaygroundPipelineJobs,
  listPlaygroundProjects,
  loadPlaygroundPolicy,
} from "@/lib/prompt-playground";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (actor) => {
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const canRead =
      hasPermission(actor, "prompts.playground.read") || hasPermission(actor, "admin.playground.read");
    if (!canRead) {
      return NextResponse.json({ error: "Akses ditolak: butuh prompts.playground.read" }, { status: 403 });
    }

    const isAdminScope = req.nextUrl.searchParams.get("scope") === "admin" && hasPermission(actor, "admin.playground.read");
    const [projects, policy, dailyRuns, masterTemplates, userCfg, presets, masterCfg, customModels] = await Promise.all([
      listPlaygroundProjects(actor.username, isAdminScope),
      loadPlaygroundPolicy(),
      countDailyPlaygroundRuns(actor.username),
      loadMasterPrompts(),
      loadUserPromptConfig(actor.username),
      loadPipelinePresets(),
      loadMasterConfig(),
      loadUserCustomModelsAsync(actor.username),
    ]);

    const pipelineJobs = listPlaygroundPipelineJobs();
    const masterModelNames = Array.isArray(masterCfg.aiModels)
      ? masterCfg.aiModels.filter((m) => m.active !== false).map((m) => m.model)
      : [];
    const customModelNames = customModels.map((m) => m.model);
    const availableModels = Array.from(new Set([...masterModelNames, ...customModelNames].filter(Boolean)));

    const effectiveModels =
      !isAdminScope && policy.allowedModels.length > 0
        ? availableModels.filter((m) => policy.allowedModels.includes(m))
        : availableModels;

    return NextResponse.json({
      projects,
      policy,
      dailyRuns,
      pipelineJobs,
      presets,
      templates: [...(userCfg.templates || []), ...masterTemplates].filter(
        (t) => t.slot === "tailored_cv" || t.slot === "cover_letter",
      ),
      models: effectiveModels.length > 0 ? effectiveModels : policy.allowedModels,
      capabilities: {
        create: hasPermission(actor, "prompts.playground.create"),
        update: hasPermission(actor, "prompts.playground.update"),
        delete: hasPermission(actor, "prompts.playground.delete"),
        execute:
          hasPermission(actor, "prompts.playground.execute") ||
          hasPermission(actor, "admin.playground.execute"),
        promote: hasPermission(actor, "prompts.playground.promote"),
        adminRead: hasPermission(actor, "admin.playground.read"),
        adminUpdate: hasPermission(actor, "admin.playground.update"),
      },
    });
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async (actor) => {
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(actor, "prompts.playground.create") && !hasPermission(actor, "admin.playground.execute")) {
      return NextResponse.json({ error: "Akses ditolak: butuh prompts.playground.create" }, { status: 403 });
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const policy = await loadPlaygroundPolicy();
    const isAdminBypass = hasPermission(actor, "admin.playground.update");

    const requestedSlot = isValidPlaygroundSlot(body.slot) ? body.slot : "tailored_cv";
    if (!isAdminBypass && !policy.allowedSlots.includes(requestedSlot)) {
      return NextResponse.json(
        { error: `Slot ${requestedSlot} tidak diizinkan oleh kebijakan Admin.` },
        { status: 403 },
      );
    }

    const project = await createPlaygroundProject(actor.username, {
      title: typeof body.title === "string" ? body.title : "New Playground Project",
      slot: requestedSlot,
      basePromptId: typeof body.basePromptId === "string" ? body.basePromptId : "",
      presetId: typeof body.presetId === "string" ? body.presetId : "",
      systemPrompt: typeof body.systemPrompt === "string" ? body.systemPrompt : "",
      userTemplate: typeof body.userTemplate === "string" ? body.userTemplate : "",
      modelOverride: typeof body.modelOverride === "string" ? body.modelOverride : "",
      compareModel: typeof body.compareModel === "string" ? body.compareModel : "",
      temperature: typeof body.temperature === "number" ? body.temperature : Math.min(0.2, policy.maxTemp),
      maxTokens: typeof body.maxTokens === "number" ? Math.min(body.maxTokens, policy.maxTokensCap) : Math.min(2048, policy.maxTokensCap),
      attachedPipelineId: typeof body.attachedPipelineId === "string" ? body.attachedPipelineId : "",
      manualJd: typeof body.manualJd === "string" ? body.manualJd : "",
      customCv: typeof body.customCv === "string" ? body.customCv : "",
    });

    return NextResponse.json({ project }, { status: 201 });
  });
}
