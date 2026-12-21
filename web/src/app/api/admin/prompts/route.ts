import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import {
  getInstalledLibrariesStatus,
  humanizeAiText,
  PROMPT_SLOTS,
  runOptimizerDryRun,
  type HumanizeMode,
  type PipelinePreset,
} from "@/lib/ai-pipeline";
import {
  isValidPromptSlot,
  loadMasterPrompts,
  loadPipelinePresets,
  saveMasterPrompts,
  savePipelinePresets,
  type PromptTemplate,
} from "@/lib/prompt-store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (actor) => {
      const [templates, presets] = await Promise.all([loadMasterPrompts(), loadPipelinePresets()]);
      return NextResponse.json({
        templates,
        presets,
        slots: PROMPT_SLOTS,
        libraries: getInstalledLibrariesStatus(),
        capabilities: {
          create: hasPermission(actor, "admin.prompts.create"),
          edit: hasPermission(actor, "admin.prompts.update"),
          delete: hasPermission(actor, "admin.prompts.delete"),
          playground: hasPermission(actor, "admin.playground.read"),
        },
      });
    },
    "admin.prompts.read",
  );
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (actor) => {
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const action = String(body.action || "");

      if (action === "simulate_optimizer") {
        const presets = await loadPipelinePresets();
        const presetId = String(body.presetId || "");
        const preset = presets.find((p) => p.id === presetId) || presets.find((p) => p.isDefault) || presets[0];
        const result = await runOptimizerDryRun({
          text: String(body.text || ""),
          structuredJson: typeof body.structuredJson === "string" ? body.structuredJson : undefined,
          preset,
        });
        return NextResponse.json({ ok: true, result, preset });
      }

      if (action === "simulate_humanizer") {
        const presets = await loadPipelinePresets();
        const presetId = String(body.presetId || "");
        const preset = presets.find((p) => p.id === presetId) || presets.find((p) => p.isDefault) || presets[0];
        const result = await humanizeAiText({
          text: String(body.text || ""),
          preset,
          sourceCvText: typeof body.sourceCvText === "string" ? body.sourceCvText : undefined,
        });
        return NextResponse.json({ ok: true, result, preset });
      }

      if (action === "create_template" || action === "create_preset") {
        if (!hasPermission(actor, "admin.prompts.create")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.prompts.create." }, { status: 403 });
        }
      } else if (action === "delete_template" || action === "delete_preset") {
        if (!hasPermission(actor, "admin.prompts.delete")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.prompts.delete." }, { status: 403 });
        }
      } else {
        if (!hasPermission(actor, "admin.prompts.update")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.prompts.update." }, { status: 403 });
        }
      }

      if (action === "create_template" || action === "update_template") {
        const slot = String(body.slot || "");
        if (!isValidPromptSlot(slot)) {
          return NextResponse.json({ error: "Slot prompt tidak valid." }, { status: 400 });
        }
        const name = String(body.name || "").trim();
        const systemPrompt = String(body.systemPrompt || "").trim();
        const userPromptTemplate = String(body.userPromptTemplate || "").trim();
        if (!name || !systemPrompt) {
          return NextResponse.json({ error: "Nama template dan System Prompt wajib diisi." }, { status: 400 });
        }
        const templates = await loadMasterPrompts();
        const now = new Date().toISOString();
        const rawId = String(body.id || `master-${slot}-${Date.now()}`)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, "-");
        const slotMeta = PROMPT_SLOTS.find((s) => s.id === slot);
        const makeDefault = Boolean(body.isDefault);
        const nextEntry: PromptTemplate = {
          id: rawId,
          slot,
          name,
          description: String(body.description || "").trim(),
          systemPrompt,
          userPromptTemplate,
          variables: slotMeta?.variables || [],
          isDefault: makeDefault,
          owner: "admin",
          defaultPresetId: String(body.defaultPresetId || "balanced-recommended"),
          createdAt: now,
          updatedAt: now,
        };
        let nextList = templates.map((t) =>
          makeDefault && t.slot === slot ? { ...t, isDefault: false } : t,
        );
        const idx = nextList.findIndex((t) => t.id === rawId);
        if (idx >= 0) {
          nextList[idx] = { ...nextList[idx], ...nextEntry, createdAt: nextList[idx].createdAt };
        } else {
          nextList = [nextEntry, ...nextList];
        }
        await saveMasterPrompts(nextList);
        return NextResponse.json({ ok: true, templates: nextList });
      }

      if (action === "set_default_template") {
        const id = String(body.id || "");
        const templates = await loadMasterPrompts();
        const target = templates.find((t) => t.id === id);
        if (!target) return NextResponse.json({ error: "Template tidak ditemukan." }, { status: 404 });
        const nextList = templates.map((t) =>
          t.slot === target.slot ? { ...t, isDefault: t.id === id, updatedAt: t.id === id ? new Date().toISOString() : t.updatedAt } : t,
        );
        await saveMasterPrompts(nextList);
        return NextResponse.json({ ok: true, templates: nextList });
      }

      if (action === "delete_template") {
        const id = String(body.id || "");
        const templates = await loadMasterPrompts();
        const target = templates.find((t) => t.id === id);
        if (!target) return NextResponse.json({ error: "Template tidak ditemukan." }, { status: 404 });
        const sameSlot = templates.filter((t) => t.slot === target.slot);
        if (sameSlot.length <= 1) {
          return NextResponse.json({ error: "Minimal satu template master harus tersisa per slot." }, { status: 400 });
        }
        let nextList = templates.filter((t) => t.id !== id);
        if (target.isDefault) {
          const fallback = nextList.find((t) => t.slot === target.slot);
          if (fallback) fallback.isDefault = true;
        }
        await saveMasterPrompts(nextList);
        return NextResponse.json({ ok: true, templates: nextList });
      }

      if (action === "create_preset" || action === "update_preset") {
        const name = String(body.name || "").trim();
        if (!name) return NextResponse.json({ error: "Nama preset wajib diisi." }, { status: 400 });
        const presets = await loadPipelinePresets();
        const id = String(body.id || `preset-${Date.now()}`)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, "-");
        const isDefault = Boolean(body.isDefault);
        const h47LevelRaw = String(body.h47Level || "balanced");
        const h47Level =
          h47LevelRaw === "conservative" || h47LevelRaw === "aggressive" ? h47LevelRaw : "balanced";
        const entry: PipelinePreset = {
          id,
          name,
          description: String(body.description || "").trim(),
          isDefault,
          isSystem: presets.find((p) => p.id === id)?.isSystem ?? false,
          enableGuardrails: Boolean(body.enableGuardrails),
          enableToon: Boolean(body.enableToon),
          enableH47: Boolean(body.enableH47),
          h47Level,
          h47MaxTokens: Math.max(300, Math.min(8000, Number(body.h47MaxTokens) || 1800)),
          enableZodRetry: Boolean(body.enableZodRetry),
          maxRetries: Math.max(0, Math.min(3, Number(body.maxRetries) || 1)),
          enableGroundingCheck: Boolean(body.enableGroundingCheck),
          temperature: Math.max(0, Math.min(1, Number(body.temperature ?? 0.2))),
          humanizeMode: (["off", "sanitize_only", "auto_rewrite"].includes(String(body.humanizeMode || ""))
            ? String(body.humanizeMode)
            : "sanitize_only") as HumanizeMode,
          slopThreshold: Math.max(0, Math.min(100, Number(body.slopThreshold ?? 25))),
          ...(body.sampleOutput && typeof body.sampleOutput === "object"
            ? { sampleOutput: body.sampleOutput as PipelinePreset["sampleOutput"] }
            : presets.find((p) => p.id === id)?.sampleOutput
              ? { sampleOutput: presets.find((p) => p.id === id)?.sampleOutput }
              : {}),
        };
        let nextPresets = presets.map((p) => (isDefault ? { ...p, isDefault: false } : p));
        const idx = nextPresets.findIndex((p) => p.id === id);
        if (idx >= 0) {
          nextPresets[idx] = entry;
        } else {
          nextPresets = [...nextPresets, entry];
        }
        await savePipelinePresets(nextPresets);
        return NextResponse.json({ ok: true, presets: nextPresets });
      }

      if (action === "set_default_preset") {
        const id = String(body.id || "");
        const presets = await loadPipelinePresets();
        if (!presets.some((p) => p.id === id)) {
          return NextResponse.json({ error: "Preset tidak ditemukan." }, { status: 404 });
        }
        const nextPresets = presets.map((p) => ({ ...p, isDefault: p.id === id }));
        await savePipelinePresets(nextPresets);
        return NextResponse.json({ ok: true, presets: nextPresets });
      }

      if (action === "delete_preset") {
        const id = String(body.id || "");
        const presets = await loadPipelinePresets();
        const target = presets.find((p) => p.id === id);
        if (!target) return NextResponse.json({ error: "Preset tidak ditemukan." }, { status: 404 });
        if (target.isSystem || presets.length <= 1) {
          return NextResponse.json({ error: "Preset sistem tidak dapat dihapus." }, { status: 400 });
        }
        const nextPresets = presets.filter((p) => p.id !== id);
        if (target.isDefault && nextPresets[0]) nextPresets[0].isDefault = true;
        await savePipelinePresets(nextPresets);
        return NextResponse.json({ ok: true, presets: nextPresets });
      }

      return NextResponse.json({ error: "Aksi tidak dikenal." }, { status: 400 });
    },
    "admin.prompts.read",
  );
}
