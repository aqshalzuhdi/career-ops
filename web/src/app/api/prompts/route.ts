import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import {
  getInstalledLibrariesStatus,
  PROMPT_SLOTS,
  runOptimizerDryRun,
} from "@/lib/ai-pipeline";
import { readPipelineTelemetry, summarizePipelineTelemetry } from "@/lib/pipeline-telemetry";
import {
  isValidPromptSlot,
  loadMasterPrompts,
  loadPipelinePresets,
  loadUserPromptConfig,
  saveUserPromptConfig,
  type PromptTemplate,
} from "@/lib/prompt-store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (actor) => {
      const username = actor?.username || "default";
      const [masterTemplates, presets, userCfg, telemetryEntries] = await Promise.all([
        loadMasterPrompts(),
        loadPipelinePresets(),
        loadUserPromptConfig(username),
        readPipelineTelemetry(username, 50),
      ]);
      return NextResponse.json({
        masterTemplates,
        userTemplates: userCfg.templates,
        selections: userCfg.selections,
        presets,
        slots: PROMPT_SLOTS,
        libraries: getInstalledLibrariesStatus(),
        telemetry: {
          entries: telemetryEntries,
          summary: summarizePipelineTelemetry(telemetryEntries),
        },
        capabilities: {
          create: hasPermission(actor, "setup.prompts.create"),
          edit: hasPermission(actor, "setup.prompts.update"),
          delete: hasPermission(actor, "setup.prompts.delete"),
          playground: hasPermission(actor, "prompts.playground.read"),
        },
      });
    },
    "setup.prompts.read",
  );
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (actor) => {
      const username = actor?.username || "default";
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

      if (action === "duplicate_template") {
        if (!hasPermission(actor, "setup.prompts.create")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin setup.prompts.create." }, { status: 403 });
        }
      } else if (action === "delete_user_template") {
        if (!hasPermission(actor, "setup.prompts.delete")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin setup.prompts.delete." }, { status: 403 });
        }
      } else {
        if (!hasPermission(actor, "setup.prompts.update")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin setup.prompts.update." }, { status: 403 });
        }
      }

      const [masterTemplates, presets, userCfg] = await Promise.all([
        loadMasterPrompts(),
        loadPipelinePresets(),
        loadUserPromptConfig(username),
      ]);

      if (action === "select_active") {
        const slot = String(body.slot || "");
        if (!isValidPromptSlot(slot)) {
          return NextResponse.json({ error: "Slot prompt tidak valid." }, { status: 400 });
        }
        const templateId = String(body.templateId || "");
        const presetId = String(body.presetId || "");
        const validTemplate = [...userCfg.templates, ...masterTemplates].find(
          (t) => t.id === templateId && t.slot === slot,
        );
        const validPreset = presets.find((p) => p.id === presetId);
        userCfg.selections[slot] = {
          templateId: validTemplate ? validTemplate.id : userCfg.selections[slot]?.templateId || "",
          presetId: validPreset ? validPreset.id : userCfg.selections[slot]?.presetId || "",
        };
        await saveUserPromptConfig(username, userCfg);
        return NextResponse.json({ ok: true, selections: userCfg.selections });
      }

      if (action === "duplicate_template") {
        const sourceId = String(body.sourceId || "");
        const source = [...userCfg.templates, ...masterTemplates].find((t) => t.id === sourceId);
        if (!source) {
          return NextResponse.json({ error: "Template sumber tidak ditemukan." }, { status: 404 });
        }
        const now = new Date().toISOString();
        const copyId = `user-${username}-${source.slot}-${Date.now()}`.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
        const copy: PromptTemplate = {
          ...source,
          id: copyId,
          name: String(body.name || `${source.name} (Copy)`).trim(),
          description: String(body.description ?? source.description).trim(),
          systemPrompt: String(body.systemPrompt ?? source.systemPrompt).trim(),
          userPromptTemplate: String(body.userPromptTemplate ?? source.userPromptTemplate).trim(),
          defaultPresetId: String(body.defaultPresetId || source.defaultPresetId || presets[0]?.id || "balanced-recommended"),
          ...(body.sampleOutput && typeof body.sampleOutput === "object"
            ? { sampleOutput: body.sampleOutput as PromptTemplate["sampleOutput"] }
            : {}),
          isDefault: false,
          owner: username,
          basedOnId: source.id,
          createdAt: now,
          updatedAt: now,
        };
        userCfg.templates = [copy, ...userCfg.templates];
        if (body.activate !== false) {
          userCfg.selections[source.slot] = {
            templateId: copy.id,
            presetId: String(
              body.defaultPresetId ||
                userCfg.selections[source.slot]?.presetId ||
                source.defaultPresetId ||
                presets[0]?.id ||
                "",
            ),
          };
        }
        await saveUserPromptConfig(username, userCfg);
        return NextResponse.json({ ok: true, userTemplates: userCfg.templates, selections: userCfg.selections, created: copy });
      }

      if (action === "update_user_template") {
        const id = String(body.id || "");
        const idx = userCfg.templates.findIndex((t) => t.id === id);
        if (idx < 0) {
          return NextResponse.json({ error: "Template pribadi tidak ditemukan." }, { status: 404 });
        }
        const prev = userCfg.templates[idx];
        const name = String(body.name || prev.name).trim();
        const systemPrompt = String(body.systemPrompt ?? prev.systemPrompt).trim();
        if (!name || !systemPrompt) {
          return NextResponse.json({ error: "Nama dan System Prompt wajib diisi." }, { status: 400 });
        }
        const nextPresetId = String(body.defaultPresetId || prev.defaultPresetId || "balanced-recommended");
        userCfg.templates[idx] = {
          ...prev,
          name,
          description: String(body.description ?? prev.description).trim(),
          systemPrompt,
          userPromptTemplate: String(body.userPromptTemplate ?? prev.userPromptTemplate).trim(),
          defaultPresetId: nextPresetId,
          ...(body.sampleOutput && typeof body.sampleOutput === "object"
            ? { sampleOutput: body.sampleOutput as PromptTemplate["sampleOutput"] }
            : {}),
          updatedAt: new Date().toISOString(),
        };
        if (
          body.defaultPresetId &&
          userCfg.selections[prev.slot]?.templateId === id &&
          presets.some((p) => p.id === nextPresetId)
        ) {
          userCfg.selections[prev.slot] = {
            templateId: id,
            presetId: nextPresetId,
          };
        }
        await saveUserPromptConfig(username, userCfg);
        return NextResponse.json({ ok: true, userTemplates: userCfg.templates, selections: userCfg.selections });
      }

      if (action === "delete_user_template") {
        const id = String(body.id || "");
        const target = userCfg.templates.find((t) => t.id === id);
        if (!target) {
          return NextResponse.json({ error: "Template pribadi tidak ditemukan." }, { status: 404 });
        }
        userCfg.templates = userCfg.templates.filter((t) => t.id !== id);
        if (userCfg.selections[target.slot]?.templateId === id) {
          delete userCfg.selections[target.slot];
        }
        await saveUserPromptConfig(username, userCfg);
        return NextResponse.json({ ok: true, userTemplates: userCfg.templates, selections: userCfg.selections });
      }

      return NextResponse.json({ error: "Aksi tidak dikenal." }, { status: 400 });
    },
    "setup.prompts.read",
  );
}
