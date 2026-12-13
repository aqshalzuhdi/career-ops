import { loadMasterConfig } from "@/lib/auth-rbac";

export function hasConfiguredAiKey(env: NodeJS.ProcessEnv | Record<string, string | undefined>): boolean {
  return Boolean(
    env.GEMINI_API_KEY?.trim() ||
    env.OPENROUTER_API_KEY?.trim() ||
    env.OPENAI_API_KEY?.trim() ||
    env.ANTHROPIC_API_KEY?.trim(),
  );
}

function pickProviderAndKey(env: NodeJS.ProcessEnv | Record<string, string | undefined>): {
  provider: string;
  model: string;
  apiKey: string;
} | null {
  const cfg = loadMasterConfig();
  const candidates: Array<{ provider: string; key: string | undefined; fallbackModel: string }> = [
    { provider: "gemini", key: env.GEMINI_API_KEY?.trim(), fallbackModel: "gemini-2.5-flash" },
    { provider: "openrouter", key: env.OPENROUTER_API_KEY?.trim(), fallbackModel: "anthropic/claude-sonnet-4" },
    { provider: "openai", key: env.OPENAI_API_KEY?.trim(), fallbackModel: "gpt-4o-mini" },
    { provider: "anthropic", key: env.ANTHROPIC_API_KEY?.trim(), fallbackModel: "claude-sonnet-4-20250514" },
  ];

  const preferred = candidates.find((c) => c.provider === cfg.defaultProvider && c.key);
  if (preferred && preferred.key) {
    return {
      provider: preferred.provider,
      model: cfg.defaultModel || preferred.fallbackModel,
      apiKey: preferred.key,
    };
  }

  const first = candidates.find((c) => c.key);
  if (!first || !first.key) return null;

  const activeForProv = (cfg.aiModels || []).find((m) => m.active && m.provider === first.provider);
  return {
    provider: first.provider,
    model: activeForProv?.model || first.fallbackModel,
    apiKey: first.key,
  };
}

export async function callDirectAi(
  prompt: string,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  options?: { webSearch?: boolean },
): Promise<string> {
  const target = pickProviderAndKey(env);
  if (!target) {
    throw new Error("Belum ada API Key AI yang terpasang. Isi GEMINI_API_KEY / OPENROUTER_API_KEY / OPENAI_API_KEY di menu API Keys.");
  }

  const { provider, model, apiKey } = target;

  if (provider === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        ...(options?.webSearch ? { tools: [{ google_search: {} }] } : {}),
        generationConfig: { temperature: 0.2 },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `Gemini API error (${res.status})`);
    }
    const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("") || "";
    if (!text.trim()) throw new Error("Gemini API mengembalikan respons kosong.");
    return text;
  }

  if (provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        messages: [{ role: "user", content: prompt }],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `Anthropic API error (${res.status})`);
    }
    const text = Array.isArray(data?.content) ? data.content.map((c: { text?: string }) => c.text || "").join("") : "";
    if (!text.trim()) throw new Error("Anthropic API mengembalikan respons kosong.");
    return text;
  }

  const endpoint = provider === "openrouter"
    ? "https://openrouter.ai/api/v1/chat/completions"
    : "https://api.openai.com/v1/chat/completions";
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      ...(provider === "openrouter" && options?.webSearch ? { plugins: [{ id: "web", max_results: 5 }] } : {}),
      temperature: 0.2,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `${provider} API error (${res.status})`);
  }
  const text = data?.choices?.[0]?.message?.content || "";
  if (!text.trim()) throw new Error(`${provider} API mengembalikan respons kosong.`);
  return text;
}
