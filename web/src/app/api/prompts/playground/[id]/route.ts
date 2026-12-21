import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import {
  deletePlaygroundProject,
  getPlaygroundProject,
  isValidPlaygroundSlot,
  loadPlaygroundPolicy,
  updatePlaygroundProject,
} from "@/lib/prompt-playground";
import { loadUserPromptConfig, saveUserPromptConfig, type PromptTemplate } from "@/lib/prompt-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteCtx = { params: Promise<{ id: string }> };

function canAccessProject(actor: { username: string; role?: string }, owner: string, adminOverride: boolean): boolean {
  return owner === actor.username || adminOverride;
}

export async function GET(req: NextRequest, ctx: RouteCtx) {
  return withApiAuth(req, async (actor) => {
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const project = await getPlaygroundProject(id);
    if (!project) return NextResponse.json({ error: "Proyek playground tidak ditemukan." }, { status: 404 });
    if (!canAccessProject(actor, project.owner, hasPermission(actor, "admin.playground.read"))) {
      return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
    }
    return NextResponse.json({ project });
  });
}

export async function PATCH(req: NextRequest, ctx: RouteCtx) {
  return withApiAuth(req, async (actor) => {
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const existing = await getPlaygroundProject(id);
    if (!existing) return NextResponse.json({ error: "Proyek playground tidak ditemukan." }, { status: 404 });

    const isAdmin = hasPermission(actor, "admin.playground.update");
    if (!hasPermission(actor, "prompts.playground.update") && !isAdmin) {
      return NextResponse.json({ error: "Akses ditolak: butuh prompts.playground.update" }, { status: 403 });
    }
    if (!canAccessProject(actor, existing.owner, isAdmin)) {
      return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const policy = await loadPlaygroundPolicy();

    const patch: Record<string, unknown> = {};
    if (typeof body.title === "string") patch.title = body.title;
    if (isValidPlaygroundSlot(body.slot)) {
      if (!isAdmin && !policy.allowedSlots.includes(body.slot)) {
        return NextResponse.json({ error: `Slot ${body.slot} tidak diizinkan oleh Admin.` }, { status: 403 });
      }
      patch.slot = body.slot;
    }
    if (typeof body.basePromptId === "string") patch.basePromptId = body.basePromptId;
    if (typeof body.presetId === "string") patch.presetId = body.presetId;
    if (typeof body.systemPrompt === "string") {
      if (!isAdmin && !policy.allowSystemPromptEdit) {
        return NextResponse.json({ error: "Edit system prompt dinonaktifkan oleh Admin." }, { status: 403 });
      }
      patch.systemPrompt = body.systemPrompt;
    }
    if (typeof body.userTemplate === "string") patch.userTemplate = body.userTemplate;
    if (typeof body.modelOverride === "string") patch.modelOverride = body.modelOverride;
    if (typeof body.compareModel === "string") patch.compareModel = body.compareModel;
    if (typeof body.temperature === "number" && Number.isFinite(body.temperature)) {
      patch.temperature = isAdmin ? body.temperature : Math.min(body.temperature, policy.maxTemp);
    }
    if (typeof body.maxTokens === "number" && Number.isFinite(body.maxTokens)) {
      patch.maxTokens = isAdmin ? body.maxTokens : Math.min(body.maxTokens, policy.maxTokensCap);
    }
    if (typeof body.attachedPipelineId === "string") patch.attachedPipelineId = body.attachedPipelineId;
    if (typeof body.manualJd === "string") patch.manualJd = body.manualJd;
    if (typeof body.customCv === "string") patch.customCv = body.customCv;

    const updated = await updatePlaygroundProject(id, actor.username, patch);
    return NextResponse.json({ project: updated });
  });
}

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  return withApiAuth(req, async (actor) => {
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const existing = await getPlaygroundProject(id);
    if (!existing) return NextResponse.json({ error: "Proyek playground tidak ditemukan." }, { status: 404 });

    const isAdmin = hasPermission(actor, "admin.playground.update");
    if (!hasPermission(actor, "prompts.playground.delete") && !isAdmin) {
      return NextResponse.json({ error: "Akses ditolak: butuh prompts.playground.delete" }, { status: 403 });
    }
    if (!canAccessProject(actor, existing.owner, isAdmin)) {
      return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
    }
    await deletePlaygroundProject(id);
    return NextResponse.json({ ok: true, id });
  });
}

export async function POST(req: NextRequest, ctx: RouteCtx) {
  return withApiAuth(req, async (actor) => {
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { id } = await ctx.params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (body.action !== "promote") {
      return NextResponse.json({ error: "Action tidak valid." }, { status: 400 });
    }
    if (!hasPermission(actor, "prompts.playground.promote") && !hasPermission(actor, "admin.playground.update")) {
      return NextResponse.json({ error: "Akses ditolak: butuh prompts.playground.promote" }, { status: 403 });
    }
    const project = await getPlaygroundProject(id);
    if (!project) return NextResponse.json({ error: "Proyek playground tidak ditemukan." }, { status: 404 });
    if (!canAccessProject(actor, project.owner, hasPermission(actor, "admin.playground.update"))) {
      return NextResponse.json({ error: "Akses ditolak." }, { status: 403 });
    }

    const cfg = await loadUserPromptConfig(actor.username);
    const now = new Date().toISOString();
    const promotedId = `user-${project.slot}-pg-${project.id}`;
    const existingIdx = (cfg.templates || []).findIndex((t) => t.id === promotedId);
    const nextTpl: PromptTemplate = {
      id: promotedId,
      slot: project.slot,
      name: `${project.title} (Playground)`,
      description: `Dipromosikan dari Prompt Playground pada ${now.slice(0, 10)}.`,
      systemPrompt: project.systemPrompt,
      userPromptTemplate: project.userTemplate,
      variables: ["cv_content", "job_description", "customization_plan", "match_with_cv"],
      owner: actor.username,
      basedOnId: project.basePromptId || undefined,
      defaultPresetId: project.presetId || undefined,
      createdAt: existingIdx >= 0 ? cfg.templates[existingIdx].createdAt : now,
      updatedAt: now,
    };

    const nextTemplates = [...(cfg.templates || [])];
    if (existingIdx >= 0) nextTemplates[existingIdx] = nextTpl;
    else nextTemplates.unshift(nextTpl);

    await saveUserPromptConfig(actor.username, {
      ...cfg,
      templates: nextTemplates,
      selections: {
        ...(cfg.selections || {}),
        [project.slot]: {
          templateId: promotedId,
          presetId: project.presetId || cfg.selections?.[project.slot]?.presetId || "",
        },
      },
    });

    return NextResponse.json({
      ok: true,
      promotedTemplateId: promotedId,
      slot: project.slot,
      name: nextTpl.name,
    });
  });
}
