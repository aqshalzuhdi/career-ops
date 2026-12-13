import { NextResponse, type NextRequest } from "next/server";
import { loadMasterConfig, loadUserEnv } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import { detectProviderModels } from "@/lib/detect-provider-models";
import {
  addUserCustomModel,
  loadUserCustomModels,
  removeUserCustomModel,
} from "@/lib/user-ai-models";

type CombinedModel = {
  id: string;
  provider: string;
  model: string;
  label?: string;
  source: "personal" | "detected" | "admin";
};

function getConfiguredProviders(env: Record<string, string | undefined>): Set<string> {
  const s = new Set<string>();
  if (env.GEMINI_API_KEY?.trim()) s.add("gemini");
  if (env.OPENROUTER_API_KEY?.trim()) s.add("openrouter");
  if (env.OPENAI_API_KEY?.trim()) s.add("openai");
  if (env.ANTHROPIC_API_KEY?.trim()) s.add("anthropic");
  return s;
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    const cfg = loadMasterConfig();
    const userEnv = user ? loadUserEnv(user.username) : {};
    const mergedEnv: Record<string, string | undefined> = { ...process.env, ...userEnv };
    const configuredProviders = getConfiguredProviders(mergedEnv);
    const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";

    const personal = user ? loadUserCustomModels(user.username) : [];
    const detected = await detectProviderModels(mergedEnv, forceRefresh);

    const seen = new Set<string>();
    const combined: CombinedModel[] = [];

    const pushUnique = (item: CombinedModel) => {
      const key = `${item.provider.toLowerCase()}::${item.model.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      combined.push(item);
    };

    for (const m of personal) {
      pushUnique({
        id: m.id,
        provider: m.provider,
        model: m.model,
        label: m.label || m.model,
        source: "personal",
      });
    }

    const userPrefProvider = userEnv.CAREER_OPS_AI_PROVIDER?.trim().toLowerCase();
    const userPrefModel = userEnv.CAREER_OPS_AI_MODEL?.trim();
    if (userPrefProvider && userPrefModel) {
      pushUnique({
        id: `user-active-${userPrefProvider}-${userPrefModel}`,
        provider: userPrefProvider,
        model: userPrefModel,
        label: userPrefModel,
        source: "personal",
      });
    }

    for (const m of detected) {
      pushUnique({
        id: m.id,
        provider: m.provider,
        model: m.model,
        label: m.label || m.model,
        source: "detected",
      });
    }

    for (const m of cfg.aiModels) {
      if (!m.active) continue;
      if (configuredProviders.size > 0 && !configuredProviders.has(m.provider.toLowerCase())) {
        continue;
      }
      pushUnique({
        id: m.id,
        provider: m.provider,
        model: m.model,
        label: m.notes ? `${m.model} (${m.notes})` : m.model,
        source: "admin",
      });
    }

    const activeDefaultProvider = userPrefProvider || cfg.defaultProvider;
    const activeDefaultModel = userPrefModel || cfg.defaultModel;

    return NextResponse.json({
      defaultProvider: activeDefaultProvider,
      defaultModel: activeDefaultModel,
      adminDefaultProvider: cfg.defaultProvider,
      adminDefaultModel: cfg.defaultModel,
      allowCustomModel: cfg.allowCustomModel,
      configuredProviders: Array.from(configuredProviders),
      personalModels: personal,
      models: combined,
    });
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) {
        return NextResponse.json({ error: "Model pribadi membutuhkan akun login." }, { status: 400 });
      }
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const provider = typeof body.provider === "string" ? body.provider.trim().toLowerCase() : "";
      const model = typeof body.model === "string" ? body.model.trim() : "";
      const label = typeof body.label === "string" ? body.label.trim() : undefined;
      if (!provider || !model) {
        return NextResponse.json({ error: "Provider dan Model ID wajib diisi." }, { status: 400 });
      }
      const personalModels = addUserCustomModel(user.username, { provider, model, label });
      return NextResponse.json({ ok: true, personalModels });
    },
    "tab_setup",
  );
}

export async function DELETE(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) {
        return NextResponse.json({ error: "Model pribadi membutuhkan akun login." }, { status: 400 });
      }
      const id = req.nextUrl.searchParams.get("id")?.trim() || "";
      if (!id) {
        return NextResponse.json({ error: "Parameter id wajib diisi." }, { status: 400 });
      }
      const personalModels = removeUserCustomModel(user.username, id);
      return NextResponse.json({ ok: true, personalModels });
    },
    "tab_setup",
  );
}
