import { recordUserAiUsageAsync } from "@/lib/ai-usage-ledger";
import { saveProviderRateLimitSnapshot } from "@/lib/provider-quota";
import { loadMasterConfig, type AiProviderEntry } from "@/lib/auth-rbac";
import { careerOpsRoot } from "@/lib/career-ops";
import { getActiveUserContext } from "@/lib/user-context";
import { resolveEffectiveProviders, resolveEffectiveProvidersAsync } from "@/lib/user-ai-models";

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
  costSource: "provider" | "estimated" | "unpriced";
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
  [/gpt-5-nano/i, [0.05, 0.4]],
  [/gpt-5-mini/i, [0.25, 2.0]],
  [/gpt-5/i, [1.25, 10.0]],
  [/gpt-4\.1-nano/i, [0.1, 0.4]],
  [/gpt-4\.1-mini/i, [0.4, 1.6]],
  [/gpt-4\.1/i, [2.0, 8.0]],
  [/gpt-4o-mini/i, [0.15, 0.6]],
  [/gpt-4o/i, [2.5, 10.0]],
  [/o4-mini/i, [1.1, 4.4]],
  [/o3-mini/i, [1.1, 4.4]],
  [/o3/i, [2.0, 8.0]],
  [/o1-mini/i, [1.1, 4.4]],
  [/o1/i, [15.0, 60.0]],
  [/claude-opus-4/i, [15.0, 75.0]],
  [/claude-sonnet-4/i, [3.0, 15.0]],
  [/claude-haiku-4/i, [0.8, 4.0]],
  [/claude-3[.-]7-sonnet/i, [3.0, 15.0]],
  [/claude-3[.-]5-sonnet/i, [3.0, 15.0]],
  [/claude-3[.-]5-haiku/i, [0.8, 4.0]],
  [/deepseek-r1|deepseek-reasoner/i, [0.55, 2.19]],
  [/deepseek/i, [0.27, 1.1]],
  [/qwen/i, [0.15, 0.6]],
  [/llama-4|llama-3\.3|llama-3\.1/i, [0.12, 0.3]],
  [/mistral/i, [0.2, 0.6]],
];

function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  explicitCost?: unknown,
): { costUsd: number | null; costSource: "provider" | "estimated" | "unpriced" } {
  if (typeof explicitCost === "number" && Number.isFinite(explicitCost) && explicitCost >= 0) {
    return { costUsd: explicitCost, costSource: "provider" };
  }
  const clean = model.includes("/") ? model.split("/").pop() || model : model;
  const hit = MODEL_PRICING_PER_1M.find(([re]) => re.test(clean));
  if (!hit) return { costUsd: null, costSource: "unpriced" };
  const [inRate, outRate] = hit[1];
  return {
    costUsd: (inputTokens / 1_000_000) * inRate + (outputTokens / 1_000_000) * outRate,
    costSource: "estimated",
  };
}

function defaultFallbackModel(providerId: string): string {
  if (providerId === "gemini") return "gemini-2.5-flash";
  if (providerId === "openrouter") return "anthropic/claude-sonnet-4";
  if (providerId === "anthropic") return "claude-sonnet-4-20250514";
  return "gpt-4o-mini";
}

export function hasConfiguredAiKey(env: NodeJS.ProcessEnv | Record<string, string | undefined>): boolean {
  const user = getActiveUserContext();
  const providers = resolveEffectiveProviders(user?.username);
  return providers.some((p) => p.status === "active" && Boolean(env[p.envKey]?.trim()));
}

export async function hasConfiguredAiKeyAsync(env: NodeJS.ProcessEnv | Record<string, string | undefined>): Promise<boolean> {
  const user = getActiveUserContext();
  const providers = await resolveEffectiveProvidersAsync(user?.username);
  return providers.some((p) => p.status === "active" && Boolean(env[p.envKey]?.trim()));
}

async function pickProviderAndKey(
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  overrides?: { providerOverride?: string; modelOverride?: string },
): Promise<{
  provider: string;
  model: string;
  apiKey: string;
  entry: AiProviderEntry;
} | null> {
  const cfg = await loadMasterConfig();
  const user = getActiveUserContext();
  const activeProviders = (await resolveEffectiveProvidersAsync(user?.username)).filter((p) => p.status === "active");

  const candidates = activeProviders.map((entry) => ({
    entry,
    provider: entry.id.toLowerCase(),
    key: env[entry.envKey]?.trim(),
    fallbackModel: defaultFallbackModel(entry.id.toLowerCase()),
  }));

  const overrideProvider = overrides?.providerOverride?.trim().toLowerCase();
  const userProvider = overrideProvider || env.CAREER_OPS_AI_PROVIDER?.trim().toLowerCase();
  const userModel = overrides?.modelOverride?.trim() || env.CAREER_OPS_AI_MODEL?.trim();

  if (overrideProvider) {
    const matched = candidates.find((c) => c.provider === overrideProvider);
    if (!matched) {
      throw new Error(`Provider "${overrideProvider}" tidak aktif atau tidak terdaftar.`);
    }
    if (!matched.key) {
      throw new Error(`API Key (${matched.entry.envKey}) untuk provider "${overrideProvider}" belum terpasang di menu AI & Usage.`);
    }
  }

  if (userProvider) {
    const userPref = candidates.find((c) => c.provider === userProvider && c.key);
    if (userPref && userPref.key) {
      const activeForProv = (cfg.aiModels || []).find((m) => m.active && m.provider.toLowerCase() === userPref.provider);
      return {
        provider: userPref.provider,
        model: userModel || activeForProv?.model || userPref.fallbackModel,
        apiKey: userPref.key,
        entry: userPref.entry,
      };
    }
  }

  const preferred = candidates.find((c) => c.provider === cfg.defaultProvider.toLowerCase() && c.key);
  if (preferred && preferred.key) {
    return {
      provider: preferred.provider,
      model: userModel || cfg.defaultModel || preferred.fallbackModel,
      apiKey: preferred.key,
      entry: preferred.entry,
    };
  }

  const first = candidates.find((c) => c.key);
  if (!first || !first.key) return null;

  const activeForProv = (cfg.aiModels || []).find((m) => m.active && m.provider.toLowerCase() === first.provider);
  return {
    provider: first.provider,
    model: userModel || activeForProv?.model || first.fallbackModel,
    apiKey: first.key,
    entry: first.entry,
  };
}

function normalizeGeminiModel(raw: string): string {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^(?:models|google|gemini)\//i, "")
    .replace(/^\/+|\/+$/g, "");
  if (!cleaned || cleaned.toLowerCase() === "default") return "gemini-2.5-flash";
  return cleaned;
}

export async function callDirectAiWithUsage(
  prompt: string,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  options?: { webSearch?: boolean; providerOverride?: string; modelOverride?: string; maxTokens?: number; skipUsageRecord?: boolean; temperature?: number },
): Promise<{ text: string; usage: DirectAiUsage }> {
  const target = await pickProviderAndKey(env, options);
  if (!target) {
    throw new Error("Belum ada API Key AI yang terpasang untuk provider aktif. Isi API key di menu AI & Usage.");
  }

  const { provider, model, apiKey, entry } = target;
  if (entry.useStream) {
    return streamDirectAi(prompt, env, options, () => {});
  }
  const baseUrl = entry.baseUrl.replace(/\/+$/, "");
  const reqTemp = typeof options?.temperature === "number" && Number.isFinite(options.temperature) ? Math.min(Math.max(options.temperature, 0), 2) : 0.2;
  const exchangeRateIdr = await getUsdToIdrRate();

  const buildUsage = (inputTokens: number, outputTokens: number, totalTokens?: number, explicitCost?: unknown): DirectAiUsage => {
    const inTok = Number.isFinite(inputTokens) ? inputTokens : 0;
    const outTok = Number.isFinite(outputTokens) ? outputTokens : 0;
    const totTok = typeof totalTokens === "number" && Number.isFinite(totalTokens) && totalTokens > 0 ? totalTokens : inTok + outTok;
    const { costUsd, costSource } = estimateCostUsd(model, inTok, outTok, explicitCost);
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
      costSource,
    };
  };

  const recordAndReturn = async (text: string, usage: DirectAiUsage): Promise<{ text: string; usage: DirectAiUsage }> => {
    if (!options?.skipUsageRecord) {
      const activeUser = getActiveUserContext();
      await recordUserAiUsageAsync(activeUser?.dataDir || careerOpsRoot(), usage, activeUser?.username);
    }
    return { text, usage };
  };

  if (entry.apiFormat === "gemini") {
    const geminiModel = normalizeGeminiModel(model);
    const url = `${baseUrl}/models/${encodeURIComponent(geminiModel)}:generateContent`;
    const callGemini = async (withSearch: boolean) => {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          ...(withSearch ? { tools: [{ google_search: {} }] } : {}),
          generationConfig: { temperature: reqTemp, maxOutputTokens: options?.maxTokens ?? 16384 },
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
    if (res.status === 429) {
      const activeUser = getActiveUserContext();
      void saveProviderRateLimitSnapshot(activeUser?.username, provider, res.headers, res.status, apiKey);
    }
    if (!res.ok || data?.error) {
      const msg = typeof data?.error === "string" ? data.error : data?.error?.message || data?.message;
      throw new Error(`[${provider}/${model}] ${msg || `Gemini API error (${res.status})`}`);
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
    return recordAndReturn(
      text,
      buildUsage(
        Number(meta.promptTokenCount || 0),
        Number(meta.candidatesTokenCount || 0),
        Number(meta.totalTokenCount || 0),
      ),
    );
  }

  if (entry.apiFormat === "anthropic") {
    const endpoint = baseUrl.endsWith("/messages") ? baseUrl : `${baseUrl}/messages`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: options?.maxTokens ?? 16384,
        ...(typeof options?.temperature === "number" ? { temperature: reqTemp } : {}),
        ...(options?.webSearch ? { tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }] } : {}),
        messages: [{ role: "user", content: prompt }],
      }),
    });
    const data = await res.json().catch(() => ({}));
    {
      const activeUser = getActiveUserContext();
      void saveProviderRateLimitSnapshot(activeUser?.username, provider, res.headers, res.status, apiKey);
    }
    if (!res.ok || data?.error) {
      const msg = typeof data?.error === "string" ? data.error : data?.error?.message || data?.message;
      throw new Error(`[${provider}/${model}] ${msg || `Anthropic API error (${res.status})`}`);
    }
    const text = Array.isArray(data?.content) ? data.content.map((c: { text?: string }) => c.text || "").join("") : "";
    if (!text.trim()) throw new Error(`[${provider}/${model}] Anthropic API mengembalikan respons kosong.`);
    const u = data?.usage || {};
    return recordAndReturn(
      text,
      buildUsage(Number(u.input_tokens || 0), Number(u.output_tokens || 0)),
    );
  }

  const endpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;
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
        ...(entry.apiFormat === "openrouter" && withWeb ? { plugins: [{ id: "web", max_results: 5 }] } : {}),
        ...(options?.maxTokens ? { max_tokens: options.maxTokens } : {}),
        temperature: reqTemp,
      }),
    });
    const data = await res.json().catch(() => ({}));
    {
      const activeUser = getActiveUserContext();
      void saveProviderRateLimitSnapshot(activeUser?.username, provider, res.headers, res.status, apiKey);
    }
    return { res, data };
  };

  let { res, data } = await callOpenAiCompat(Boolean(options?.webSearch));
  if (!res.ok && entry.apiFormat === "openrouter" && options?.webSearch) {
    if (res.status === 402 || res.status === 403 || res.status === 429) {
      ({ res, data } = await callOpenAiCompat(false));
    }
  }
  if (!res.ok || data?.error) {
    const msg =
      typeof data?.error === "string"
        ? data.error
        : data?.error?.message || data?.message || data?.detail || data?.msg;
    throw new Error(`[${provider}/${model}] ${msg || `${provider} API error (${res.status})`}`);
  }
  const rawMsg = data?.choices?.[0]?.message;
  const rawContent = Array.isArray(rawMsg?.content)
    ? rawMsg.content.map((c: { text?: string }) => c?.text || "").join("")
    : String(rawMsg?.content || "");
  const text = rawContent.trim() ? rawContent : String(rawMsg?.reasoning_content || "");
  if (!text.trim()) {
    const extra = data?.message || data?.detail || data?.msg || "";
    const snippet = extra ? String(extra) : JSON.stringify(data).slice(0, 200);
    throw new Error(`[${provider}/${model}] Respons kosong (${snippet}).`);
  }
  const u = data?.usage || {};
  const explicitCost = u.cost ?? u.cost_details?.upstream_inference_cost;
  return recordAndReturn(
    text,
    buildUsage(Number(u.prompt_tokens || 0), Number(u.completion_tokens || 0), Number(u.total_tokens || 0), explicitCost),
  );
}

export async function callDirectAi(
  prompt: string,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  options?: { webSearch?: boolean; providerOverride?: string; modelOverride?: string; maxTokens?: number; temperature?: number },
): Promise<string> {
  const { text } = await callDirectAiWithUsage(prompt, env, options);
  return text;
}

async function consumeSseLines(
  body: ReadableStream<Uint8Array>,
  onData: (payload: string) => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        onData(payload);
      }
    }
    const tail = buffer.trim();
    if (tail.startsWith("data:")) {
      const payload = tail.slice(5).trim();
      if (payload && payload !== "[DONE]") onData(payload);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
}

export async function streamDirectAi(
  prompt: string,
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
  options: { webSearch?: boolean; providerOverride?: string; modelOverride?: string; maxTokens?: number; skipUsageRecord?: boolean; temperature?: number } | undefined,
  onDelta: (chunk: string) => void,
): Promise<{ text: string; usage: DirectAiUsage }> {
  const target = await pickProviderAndKey(env, options);
  if (!target) {
    throw new Error("Belum ada API Key AI yang terpasang untuk provider aktif. Isi API key di menu AI & Usage.");
  }

  const { provider, model, apiKey, entry } = target;
  const baseUrl = entry.baseUrl.replace(/\/+$/, "");
  const reqTemp = typeof options?.temperature === "number" && Number.isFinite(options.temperature) ? Math.min(Math.max(options.temperature, 0), 2) : 0.2;
  const exchangeRateIdr = await getUsdToIdrRate();

  const buildUsage = (inputTokens: number, outputTokens: number, totalTokens?: number, explicitCost?: unknown): DirectAiUsage => {
    const inTok = Number.isFinite(inputTokens) ? inputTokens : 0;
    const outTok = Number.isFinite(outputTokens) ? outputTokens : 0;
    const totTok = typeof totalTokens === "number" && Number.isFinite(totalTokens) && totalTokens > 0 ? totalTokens : inTok + outTok;
    const { costUsd, costSource } = estimateCostUsd(model, inTok, outTok, explicitCost);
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
      costSource,
    };
  };

  const finalize = async (text: string, usage: DirectAiUsage) => {
    if (!options?.skipUsageRecord) {
      const activeUser = getActiveUserContext();
      await recordUserAiUsageAsync(activeUser?.dataDir || careerOpsRoot(), usage, activeUser?.username);
    }
    return { text, usage };
  };

  let fullText = "";
  let inTok = 0;
  let outTok = 0;
  let totTok = 0;
  let explicitCost: unknown = undefined;

  if (entry.apiFormat === "gemini") {
    const geminiModel = normalizeGeminiModel(model);
    const url = `${baseUrl}/models/${encodeURIComponent(geminiModel)}:streamGenerateContent?alt=sse`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: reqTemp, maxOutputTokens: options?.maxTokens ?? 16384 },
      }),
    });
    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({}));
      const msg = typeof errData?.error === "string" ? errData.error : errData?.error?.message || `Gemini stream error (${res.status})`;
      throw new Error(`[${provider}/${model}] ${msg}`);
    }
    await consumeSseLines(res.body, (payload) => {
      try {
        const data = JSON.parse(payload);
        const parts: Array<{ text?: string; thought?: boolean }> = data?.candidates?.[0]?.content?.parts || [];
        for (const p of parts) {
          if (!p.thought && p.text) {
            fullText += p.text;
            onDelta(p.text);
          }
        }
        const meta = data?.usageMetadata;
        if (meta) {
          inTok = Number(meta.promptTokenCount || inTok);
          outTok = Number(meta.candidatesTokenCount || outTok);
          totTok = Number(meta.totalTokenCount || totTok);
        }
      } catch {
      }
    });
    return finalize(fullText, buildUsage(inTok, outTok, totTok));
  }

  if (entry.apiFormat === "anthropic") {
    const endpoint = baseUrl.endsWith("/messages") ? baseUrl : `${baseUrl}/messages`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: options?.maxTokens ?? 16384,
        stream: true,
        ...(typeof options?.temperature === "number" ? { temperature: reqTemp } : {}),
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({}));
      const msg = typeof errData?.error === "string" ? errData.error : errData?.error?.message || `Anthropic stream error (${res.status})`;
      throw new Error(`[${provider}/${model}] ${msg}`);
    }
    await consumeSseLines(res.body, (payload) => {
      try {
        const data = JSON.parse(payload);
        if (data?.type === "content_block_delta" && typeof data?.delta?.text === "string") {
          fullText += data.delta.text;
          onDelta(data.delta.text);
        }
        if (data?.type === "message_start" && data?.message?.usage?.input_tokens) {
          inTok = Number(data.message.usage.input_tokens || inTok);
        }
        if (data?.type === "message_delta" && data?.usage?.output_tokens) {
          outTok = Number(data.usage.output_tokens || outTok);
        }
      } catch {
      }
    });
    return finalize(fullText, buildUsage(inTok, outTok));
  }

  const endpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;
  const callStreamReq = (includeUsage: boolean) => fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      stream: true,
      ...(includeUsage ? { stream_options: { include_usage: true } } : {}),
      messages: [{ role: "user", content: prompt }],
      ...(options?.maxTokens ? { max_tokens: options.maxTokens } : {}),
      temperature: reqTemp,
    }),
  });
  let res = await callStreamReq(true);
  if (res.status === 400) {
    const errText = await res.clone().text().catch(() => "");
    if (/stream_options|include_usage|unknown|unrecognized|extra/i.test(errText)) {
      res = await callStreamReq(false);
    }
  }
  {
    const activeUser = getActiveUserContext();
    void saveProviderRateLimitSnapshot(activeUser?.username, provider, res.headers, res.status, apiKey);
  }
  if (!res.ok || !res.body) {
    const errData = await res.json().catch(() => ({}));
    const msg = typeof errData?.error === "string" ? errData.error : errData?.error?.message || errData?.message || `${provider} stream error (${res.status})`;
    throw new Error(`[${provider}/${model}] ${msg}`);
  }
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("application/json")) {
    const data = await res.json().catch(() => ({}));
    if (data?.error) {
      const msg = typeof data.error === "string" ? data.error : data.error?.message || data?.message || `${provider} API error (${res.status})`;
      throw new Error(`[${provider}/${model}] ${msg}`);
    }
    const rawMsg = data?.choices?.[0]?.message;
    const rawContent = Array.isArray(rawMsg?.content)
      ? rawMsg.content.map((c: { text?: string }) => c?.text || "").join("")
      : String(rawMsg?.content || "");
    const text = rawContent.trim() ? rawContent : String(rawMsg?.reasoning_content || "");
    if (!text.trim()) {
      throw new Error(`[${provider}/${model}] Respons stream kosong.`);
    }
    onDelta(text);
    const u = data?.usage || {};
    return finalize(
      text,
      buildUsage(Number(u.prompt_tokens || 0), Number(u.completion_tokens || 0), Number(u.total_tokens || 0), u.cost ?? u.cost_details?.upstream_inference_cost),
    );
  }
  let reasoningFallback = "";
  let streamError: string | null = null;
  await consumeSseLines(res.body, (payload) => {
    try {
      const data = JSON.parse(payload);
      if (data?.error) {
        streamError = typeof data.error === "string" ? data.error : data.error?.message || JSON.stringify(data.error);
        return;
      }
      const delta = data?.choices?.[0]?.delta;
      const chunk = Array.isArray(delta?.content)
        ? delta.content.map((c: { text?: string }) => c?.text || "").join("")
        : (typeof delta?.content === "string" ? delta.content : "");
      if (chunk) {
        fullText += chunk;
        onDelta(chunk);
      } else if (typeof delta?.reasoning_content === "string" && delta.reasoning_content) {
        reasoningFallback += delta.reasoning_content;
      }
      if (data?.usage) {
        inTok = Number(data.usage.prompt_tokens || inTok);
        outTok = Number(data.usage.completion_tokens || outTok);
        totTok = Number(data.usage.total_tokens || totTok);
        explicitCost = data.usage.cost ?? data.usage.cost_details?.upstream_inference_cost ?? explicitCost;
      }
    } catch {
    }
  });
  if (streamError) {
    throw new Error(`[${provider}/${model}] ${streamError}`);
  }
  if (!fullText.trim() && reasoningFallback.trim()) {
    fullText = reasoningFallback;
    onDelta(reasoningFallback);
  }
  if (!fullText.trim()) {
    throw new Error(`[${provider}/${model}] Respons stream kosong.`);
  }
  return finalize(fullText, buildUsage(inTok, outTok, totTok, explicitCost));
}
