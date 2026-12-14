import crypto from "node:crypto";
import { getDefaultAiProviders, type AiProviderEntry } from "@/lib/auth-rbac";

export type DetectedModel = {
  id: string;
  provider: string;
  model: string;
  label?: string;
  source: "detected";
};

const CACHE_TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; models: DetectedModel[] }>();

function fingerprint(
  env: Record<string, string | undefined>,
  providers: AiProviderEntry[],
): string {
  const raw = providers
    .filter((p) => p.status === "active")
    .map((p) => `${p.id}:${p.baseUrl}:${p.apiFormat}:${env[p.envKey]?.trim() || ""}`)
    .join("|");
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 16);
}

async function fetchGeminiModels(p: AiProviderEntry, apiKey: string): Promise<DetectedModel[]> {
  const base = p.baseUrl.replace(/\/+$/, "");
  const url = `${base}/models?key=${encodeURIComponent(apiKey)}&pageSize=100`;
  const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    models?: Array<{
      name?: string;
      displayName?: string;
      supportedGenerationMethods?: string[];
    }>;
  };
  const out: DetectedModel[] = [];
  for (const m of data.models || []) {
    if (!m.name) continue;
    const methods = m.supportedGenerationMethods || [];
    if (methods.length > 0 && !methods.includes("generateContent")) continue;
    const model = m.name.replace(/^models\//, "");
    out.push({
      id: `detected-${p.id}-${model}`,
      provider: p.id,
      model,
      label: m.displayName || model,
      source: "detected",
    });
  }
  return out;
}

async function fetchOpenRouterModels(p: AiProviderEntry, apiKey: string): Promise<DetectedModel[]> {
  const base = p.baseUrl.replace(/\/+$/, "");
  const res = await fetch(`${base}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    data?: Array<{ id?: string; name?: string }>;
  };
  const out: DetectedModel[] = [];
  for (const m of (data.data || []).slice(0, 250)) {
    if (!m.id) continue;
    out.push({
      id: `detected-${p.id}-${m.id}`,
      provider: p.id,
      model: m.id,
      label: m.name || m.id,
      source: "detected",
    });
  }
  return out;
}

async function fetchOpenAiCompatModels(p: AiProviderEntry, apiKey: string): Promise<DetectedModel[]> {
  const base = p.baseUrl.replace(/\/+$/, "");
  const rootBase = base.replace(/\/chat\/completions$/i, "");
  const url = rootBase.endsWith("/models") ? rootBase : `${rootBase}/models`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    data?: Array<{ id?: string }>;
  };
  const isOfficialOpenAi = p.id === "openai";
  const allowRe = /^(gpt-|o1|o3|o4|chatgpt-)/i;
  const denyRe = /(embedding|whisper|tts|dall-e|moderation|realtime|audio|transcribe|search)/i;
  const out: DetectedModel[] = [];
  for (const m of data.data || []) {
    if (!m.id) continue;
    if (isOfficialOpenAi && (!allowRe.test(m.id) || denyRe.test(m.id))) continue;
    out.push({
      id: `detected-${p.id}-${m.id}`,
      provider: p.id,
      model: m.id,
      label: m.id,
      source: "detected",
    });
  }
  return out.sort((a, b) => a.model.localeCompare(b.model));
}

async function fetchAnthropicModels(p: AiProviderEntry, apiKey: string): Promise<DetectedModel[]> {
  const base = p.baseUrl.replace(/\/+$/, "");
  const res = await fetch(`${base}/models`, {
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    data?: Array<{ id?: string; display_name?: string }>;
  };
  const out: DetectedModel[] = [];
  for (const m of data.data || []) {
    if (!m.id) continue;
    out.push({
      id: `detected-${p.id}-${m.id}`,
      provider: p.id,
      model: m.id,
      label: m.display_name || m.id,
      source: "detected",
    });
  }
  return out;
}

export async function detectProviderModels(
  env: Record<string, string | undefined>,
  forceRefresh = false,
  providers?: AiProviderEntry[],
): Promise<DetectedModel[]> {
  const list = (providers && providers.length > 0 ? providers : getDefaultAiProviders()).filter(
    (p) => p.status === "active",
  );
  const fp = fingerprint(env, list);
  const hit = cache.get(fp);
  if (!forceRefresh && hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return hit.models;
  }

  const tasks: Promise<DetectedModel[]>[] = [];
  for (const p of list) {
    const key = env[p.envKey]?.trim();
    if (!key) continue;
    if (p.apiFormat === "gemini") tasks.push(fetchGeminiModels(p, key));
    else if (p.apiFormat === "openrouter") tasks.push(fetchOpenRouterModels(p, key));
    else if (p.apiFormat === "anthropic") tasks.push(fetchAnthropicModels(p, key));
    else tasks.push(fetchOpenAiCompatModels(p, key));
  }

  if (tasks.length === 0) return [];

  const settled = await Promise.allSettled(tasks);
  const models: DetectedModel[] = [];
  for (const r of settled) {
    if (r.status === "fulfilled") models.push(...r.value);
  }
  cache.set(fp, { at: Date.now(), models });
  return models;
}
