import { NextResponse, type NextRequest } from "next/server";
import {
  buildModelsMap,
  hasPermission,
  loadMasterConfig,
  loadRolesDb,
  saveMasterConfig,
  type AiModelEntry,
  type AiProviderEntry,
} from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import { normalizeProviderEntry } from "@/lib/user-ai-models";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (actor) => {
      const rolesDb = await loadRolesDb();
      return NextResponse.json({
        settings: await loadMasterConfig(),
        roles: (rolesDb.roles || []).map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
        })),
        capabilities: {
          create: hasPermission(actor, "admin.settings.create"),
          edit: hasPermission(actor, "admin.settings.update"),
          delete: hasPermission(actor, "admin.settings.delete"),
          testQuota: hasPermission(actor, "admin.settings.test_quota"),
        },
      });
    },
    "admin.settings.read",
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
      const action = String(body.action || "save_general");
      if (action === "add_model" || action === "add_provider") {
        if (!hasPermission(actor, "admin.settings.create")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.settings.create." }, { status: 403 });
        }
      } else if (action === "delete_model" || action === "delete_provider") {
        if (!hasPermission(actor, "admin.settings.delete")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.settings.delete." }, { status: 403 });
        }
      } else {
        if (!hasPermission(actor, "admin.settings.update")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.settings.update." }, { status: 403 });
        }
      }

      const current = await loadMasterConfig();
      let aiModels: AiModelEntry[] = current.aiModels;
      if (Array.isArray(body.aiModels)) {
        aiModels = body.aiModels
          .map((item): AiModelEntry | null => {
            const r = item as Record<string, unknown>;
            const provider = String(r.provider || "").trim().toLowerCase();
            const model = String(r.model || "").trim();
            if (!provider || !model) return null;
            return {
              id: String(r.id || (provider + "-" + model)).replace(/[^a-z0-9_-]/gi, "-").toLowerCase(),
              provider,
              model,
              type: String(r.type || "general").trim() || "general",
              active: Boolean(r.active),
              notes: String(r.notes || "").trim(),
            };
          })
          .filter((x): x is AiModelEntry => x !== null);
      }

      let aiProviders: AiProviderEntry[] = current.aiProviders;
      if (Array.isArray(body.aiProviders)) {
        aiProviders = body.aiProviders
          .map((item) => normalizeProviderEntry((item || {}) as Record<string, unknown>))
          .filter((x): x is AiProviderEntry => x !== null);
      }

      const enableLocalAiEngine =
        typeof body.enableLocalAiEngine === "boolean" ? body.enableLocalAiEngine : current.enableLocalAiEngine;
      const enableDirectAiApi =
        typeof body.enableDirectAiApi === "boolean" ? body.enableDirectAiApi : current.enableDirectAiApi;
      if (!enableLocalAiEngine && !enableDirectAiApi) {
        return NextResponse.json(
          { error: "Minimal salah satu AI Engine (Local CLI atau Direct AI API) harus aktif." },
          { status: 400 },
        );
      }

      const next = {
        ...current,
        enableLocalAiEngine,
        enableDirectAiApi,
        ...(typeof body.defaultProvider === "string" ? { defaultProvider: body.defaultProvider.trim().toLowerCase() } : {}),
        ...(typeof body.defaultModel === "string" ? { defaultModel: body.defaultModel.trim() } : {}),
        ...(typeof body.allowCustomModel === "boolean" ? { allowCustomModel: body.allowCustomModel } : {}),
        ...(typeof body.maxAgentSteps === "number" ? { maxAgentSteps: Math.max(1, Math.min(64, body.maxAgentSteps)) } : {}),
        ...(typeof body.defaultMaxCvPages === "number" && Number.isInteger(body.defaultMaxCvPages) ? { defaultMaxCvPages: Math.max(1, Math.min(20, body.defaultMaxCvPages)) } : {}),
        ...(typeof body.allowRegistration === "boolean" ? { allowRegistration: body.allowRegistration } : {}),
        ...(typeof body.defaultRole === "string" ? { defaultRole: body.defaultRole } : {}),
        ...(typeof body.systemPromptPrefix === "string" ? { systemPromptPrefix: body.systemPromptPrefix } : {}),
        aiProviders,
        aiModels,
        models: buildModelsMap(aiModels),
      };
      await saveMasterConfig(next);
      return NextResponse.json({ ok: true, settings: next });
    },
    "admin.settings.read",
  );
}
