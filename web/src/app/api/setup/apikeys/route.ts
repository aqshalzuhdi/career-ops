import { NextResponse, type NextRequest } from "next/server";
import { hasPermission, loadMasterConfig, loadUserEnvAsync, saveUserEnvAsync } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import { resolveEffectiveProvidersAsync } from "@/lib/user-ai-models";

const BASE_ALLOWED_KEYS = [
  "GEMINI_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "JOBSTREET_PROXY",
] as const;

async function getAllowedKeys(username?: string): Promise<string[]> {
  const cfg = await loadMasterConfig();
  const set = new Set<string>(BASE_ALLOWED_KEYS);
  for (const p of cfg.aiProviders || []) {
    if (p.envKey && /^[A-Z0-9_]{3,64}$/.test(p.envKey)) set.add(p.envKey);
  }
  for (const p of await resolveEffectiveProvidersAsync(username)) {
    if (p.envKey && /^[A-Z0-9_]{3,64}$/.test(p.envKey)) set.add(p.envKey);
  }
  return Array.from(set);
}

function maskValue(v: string | undefined): string {
  if (!v) return "";
  if (v.length <= 8) return "••••••••";
  return `${v.slice(0, 4)}••••${v.slice(-4)}`;
}

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      const env = user ? await loadUserEnvAsync(user.username) : {};
      const keys: Record<string, { configured: boolean; masked: string }> = {};
      for (const k of await getAllowedKeys(user?.username)) {
        const val = env[k] || "";
        keys[k] = { configured: Boolean(val), masked: maskValue(val) };
      }
      const masterIds = new Set(((await loadMasterConfig()).aiProviders || []).map((m) => String(m.id || "").toLowerCase()));
      const effectiveProviders = await resolveEffectiveProvidersAsync(user?.username);
      const providerLabels: Record<string, { name: string; custom: boolean; status: string }> = {};
      for (const p of effectiveProviders) {
        if (p.envKey) {
          providerLabels[p.envKey] = {
            name: p.name || p.id,
            custom: !masterIds.has(String(p.id || "").toLowerCase()),
            status: p.status || "active",
          };
        }
      }
      return NextResponse.json({
        keys,
        providerLabels,
        aiProvider: env.CAREER_OPS_AI_PROVIDER || "",
        aiModel: env.CAREER_OPS_AI_MODEL || "",
        capabilities: {
          read: hasPermission(user, "setup.apikeys.read"),
          update: hasPermission(user, "setup.apikeys.update"),
        },
      });
    },
    "setup.apikeys.read",
  );
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) {
        return NextResponse.json({ error: "API key per-user membutuhkan mode multi-user." }, { status: 400 });
      }
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const allowed = await getAllowedKeys(user.username);
      const updates: Record<string, string> = {};
      for (const k of allowed) {
        if (typeof body[k] === "string") {
          updates[k] = body[k];
        }
      }
      if (typeof body.aiProvider === "string") updates.CAREER_OPS_AI_PROVIDER = body.aiProvider.trim().toLowerCase();
      if (typeof body.aiModel === "string") updates.CAREER_OPS_AI_MODEL = body.aiModel.trim();
      await saveUserEnvAsync(user.username, updates);
      return NextResponse.json({ ok: true });
    },
    "setup.apikeys.update",
  );
}
