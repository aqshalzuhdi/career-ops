import { loadMasterConfig } from "@/lib/auth-rbac";

export type DirectAiUsage = {
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number | null;
  costIdr: number | null;
  exchangeRateIdr: number;
  priced: boolean;
};

const DEFAULT_USD_TO_IDR = 16200;
let rateCache: { rate: number; at: number } | null = null;

async function getUsdToIdrRate(): Promise<number> {
  if (rateCache && Date.now() - rateCache.at < 6 * 3600_000) return rateCache.rate;
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", {
      signal: AbortSignal.timeout(2000),
    });
    if (res.ok) {
      const data = await res.json();
      const idr = Number(data?.rates?.IDR);
      if (Number.isFinite(idr) && idr > 1000) {
        rateCache = { rate: idr, at: Date.now() };
        return idr;
      }
    }
  } catch {
  }
  return rateCache?.rate ?? DEFAULT_USD_TO_IDR;
}

const MODEL_PRICING_PER_1M: Array<[RegExp, [number, number]]> = [
  [/^gemini-3[.-].*flash-lite/i, [0.1, 0.4]],
  [/^gemini-3[.-].*flash/i, [0.15, 0.6]],
  [/^gemini-3[.-].*pro/i, [1.25, 10.0]],
  [/^gemini-2\.5-flash-lite/i, [0.1, 0.4]],
  [/^gemini-2\.5-flash/i, [0.15, 0.6]],
  [/^gemini-2\.5-pro/i, [1.25, 10.0]],
  [/^gemini-2\.0-flash/i, [0.1, 0.4]],
  [/^gemini-1\.5-flash/i, [0.075, 0.3]],
  [/^gemini-1\.5-pro/i, [1.25, 5.0]],
  [/gpt-4o-mini/i, [0.15, 0.6]],
  [/gpt-4o/i, [2.5, 10.0]],
  [/gpt-4\.1-mini/i, [0.4, 1.6]],
  [/gpt-4\.1/i, [2.0, 8.0]],
  [/claude-sonnet-4/i, [3.0, 15.0]],
  [/claude-3[.-]5-sonnet/i, [3.0, 15.0]],
  [/claude-3[.-]5-haiku/i, [0.8, 4.0]],
];

function estimateCostUsd(model: string, inputTokens: number, outputTokens: number, explicitCost?: unknown): number | null {
  if (typeof explicitCost === "number" && Number.isFinite(explicitCost) && explicitCost >= 0) {
    return explicitCost;
  }
  const clean = model.includes("/") ? model.split("/").pop() || model : model;
  const hit = MODEL_PRICING_PER_1M.find(([re]) => re.test(clean));
  if (!hit) return null;
  const [inRate, outRate] = hit[1];
  return (inputTokens / 1_000_000) * inRate + (outputTokens / 1_000_000) * outRate;
}

export function hasConfiguredAiKey(env: NodeJS.ProcessEnv | Record<string, string | undefined>): boolean {
  return Boolean(
    env.GEMINI_API_KEY?.trim() ||
    env.OPENROUTER_API_KEY?.trim() ||
    env.OPENAI_API_KEY?.trim() ||
    env.ANTHROPIC_API_KEY?.trim(),
  );
}

function pickProviderAndKey(
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  overrides?: { providerOverride?: string; modelOverride?: string },
): {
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

  const overrideProvider = overrides?.providerOverride?.trim().toLowerCase();
  const userProvider = overrideProvider || env.CAREER_OPS_AI_PROVIDER?.trim().toLowerCase();
  const userModel = overrides?.modelOverride?.trim() || env.CAREER_OPS_AI_MODEL?.trim();

  if (overrideProvider) {
    const matched = candidates.find((c) => c.provider === overrideProvider);
    if (matched && !matched.key) {
      throw new Error(`API Key untuk provider "${overrideProvider}" belum terpasang di menu AI & Usage.`);
    }
  }

  if (userProvider) {
    const userPref = candidates.find((c) => c.provider === userProvider && c.key);
    if (userPref && userPref.key) {
      const activeForProv = (cfg.aiModels || []).find((m) => m.active && m.provider === userPref.provider);
      return {
        provider: userPref.provider,
        model: userModel || activeForProv?.model || userPref.fallbackModel,
        apiKey: userPref.key,
      };
    }
  }

  const preferred = candidates.find((c) => c.provider === cfg.defaultProvider && c.key);
  if (preferred && preferred.key) {
    return {
      provider: preferred.provider,
      model: userModel || cfg.defaultModel || preferred.fallbackModel,
      apiKey: preferred.key,
    };
  }

  const first = candidates.find((c) => c.key);
  if (!first || !first.key) return null;

  const activeForProv = (cfg.aiModels || []).find((m) => m.active && m.provider === first.provider);
  return {
    provider: first.provider,
    model: userModel || activeForProv?.model || first.fallbackModel,
    apiKey: first.key,
  };
}

export async function callDirectAiWithUsage(
  prompt: string,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  options?: { webSearch?: boolean; providerOverride?: string; modelOverride?: string },
): Promise<{ text: string; usage: DirectAiUsage }> {
  const target = pickProviderAndKey(env, options);
  if (!target) {
    throw new Error("Belum ada API Key AI yang terpasang. Isi GEMINI_API_KEY / OPENROUTER_API_KEY / OPENAI_API_KEY di menu AI & Usage.");
  }

  const { provider, model, apiKey } = target;
  const exchangeRateIdr = await getUsdToIdrRate();

  const buildUsage = (inputTokens: number, outputTokens: number, totalTokens?: number, explicitCost?: unknown): DirectAiUsage => {
    const inTok = Number.isFinite(inputTokens) ? inputTokens : 0;
    const outTok = Number.isFinite(outputTokens) ? outputTokens : 0;
    const totTok = typeof totalTokens === "number" && Number.isFinite(totalTokens) ? totalTokens : inTok + outTok;
    const costUsd = estimateCostUsd(model, inTok, outTok, explicitCost);
    return {
      provider,
      model,
      inputTokens: inTok,
      outputTokens: outTok,
      totalTokens: totTok,
      costUsd,
      costIdr: costUsd !== null ? costUsd * exchangeRateIdr : null,
      exchangeRateIdr,
      priced: costUsd !== null,
    };
  };

  if (provider === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const callGemini = async (withSearch: boolean) => {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          ...(withSearch ? { tools: [{ google_search: {} }] } : {}),
          generationConfig: { temperature: 0.2, maxOutputTokens: 8192 },
        }),
      });
      const data = await res.json().catch(() => ({}));
      return { res, data };
    };

    let { res, data } = await callGemini(Boolean(options?.webSearch));
    if (!res.ok && options?.webSearch) {
      const errMsg = String(data?.error?.message || "");
      if (res.status === 429 || res.status === 400 || /quota|grounding|google_search|tool/i.test(errMsg)) {
        ({ res, data } = await callGemini(false));
      }
    }
    if (!res.ok) {
      throw new Error(`[${provider}/${model}] ${data?.error?.message || `Gemini API error (${res.status})`}`);
    }
    const parts: Array<{ text?: string; thought?: boolean }> = data?.candidates?.[0]?.content?.parts || [];
    const nonThought = parts.filter((p) => !p.thought).map((p) => p.text || "").join("");
    const text = nonThought.trim() ? nonThought : parts.map((p) => p.text || "").join("");
    if (!text.trim()) {
      const finishReason = data?.candidates?.[0]?.finishReason;
      const blockReason = data?.promptFeedback?.blockReason;
      const reason = [finishReason ? `finishReason=${finishReason}` : "", blockReason ? `blockReason=${blockReason}` : ""].filter(Boolean).join(", ");
      throw new Error(`[${provider}/${model}] Gemini API mengembalikan respons kosong${reason ? ` (${reason})` : ""}.`);
    }
    const meta = data?.usageMetadata || {};
    return {
      text,
      usage: buildUsage(
        Number(meta.promptTokenCount || 0),
        Number(meta.candidatesTokenCount || 0),
        Number(meta.totalTokenCount || 0),
      ),
    };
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
        ...(options?.webSearch ? { tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }] } : {}),
        messages: [{ role: "user", content: prompt }],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`[${provider}/${model}] ${data?.error?.message || `Anthropic API error (${res.status})`}`);
    }
    const text = Array.isArray(data?.content) ? data.content.map((c: { text?: string }) => c.text || "").join("") : "";
    if (!text.trim()) throw new Error(`[${provider}/${model}] Anthropic API mengembalikan respons kosong.`);
    const u = data?.usage || {};
    return {
      text,
      usage: buildUsage(Number(u.input_tokens || 0), Number(u.output_tokens || 0)),
    };
  }

  const endpoint = provider === "openrouter"
    ? "https://openrouter.ai/api/v1/chat/completions"
    : "https://api.openai.com/v1/chat/completions";
  const callOpenAiCompat = async (withWeb: boolean) => {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        ...(provider === "openrouter" && withWeb ? { plugins: [{ id: "web", max_results: 5 }] } : {}),
        temperature: 0.2,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };

  let { res, data } = await callOpenAiCompat(Boolean(options?.webSearch));
  if (!res.ok && provider === "openrouter" && options?.webSearch) {
    if (res.status === 402 || res.status === 403 || res.status === 429) {
      ({ res, data } = await callOpenAiCompat(false));
    }
  }
  if (!res.ok) {
    throw new Error(`[${provider}/${model}] ${data?.error?.message || `${provider} API error (${res.status})`}`);
  }
  const text = data?.choices?.[0]?.message?.content || "";
  if (!text.trim()) throw new Error(`[${provider}/${model}] ${provider} API mengembalikan respons kosong.`);
  const u = data?.usage || {};
  return {
    text,
    usage: buildUsage(Number(u.prompt_tokens || 0), Number(u.completion_tokens || 0), Number(u.total_tokens || 0), u.cost),
  };
}

export async function callDirectAi(
  prompt: string,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  options?: { webSearch?: boolean; providerOverride?: string; modelOverride?: string },
): Promise<string> {
  const { text } = await callDirectAiWithUsage(prompt, env, options);
  return text;
}
