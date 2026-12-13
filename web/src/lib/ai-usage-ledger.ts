import fs from "node:fs";
import path from "node:path";
import type { DirectAiUsage } from "@/lib/direct-ai";

export type AiUsageSummary = {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  totalUsd: number;
  totalIdr: number;
  requests: number;
  lastProvider: string;
  lastModel: string;
  updatedAt: string | null;
};

const EMPTY_SUMMARY: AiUsageSummary = {
  totalTokens: 0,
  inputTokens: 0,
  outputTokens: 0,
  totalUsd: 0,
  totalIdr: 0,
  requests: 0,
  lastProvider: "",
  lastModel: "",
  updatedAt: null,
};

function ledgerPath(dataDir: string): string {
  return path.join(dataDir, "data", "ai-usage.json");
}

export function readUserAiUsage(dataDir: string): AiUsageSummary {
  try {
    const raw = fs.readFileSync(ledgerPath(dataDir), "utf8");
    const parsed = JSON.parse(raw) as Partial<AiUsageSummary>;
    return {
      totalTokens: Number(parsed.totalTokens || 0),
      inputTokens: Number(parsed.inputTokens || 0),
      outputTokens: Number(parsed.outputTokens || 0),
      totalUsd: Number(parsed.totalUsd || 0),
      totalIdr: Number(parsed.totalIdr || 0),
      requests: Number(parsed.requests || 0),
      lastProvider: typeof parsed.lastProvider === "string" ? parsed.lastProvider : "",
      lastModel: typeof parsed.lastModel === "string" ? parsed.lastModel : "",
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    };
  } catch {
    return { ...EMPTY_SUMMARY };
  }
}

export function recordUserAiUsage(dataDir: string, usage: DirectAiUsage): void {
  try {
    const file = ledgerPath(dataDir);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const cur = readUserAiUsage(dataDir);
    const next: AiUsageSummary = {
      totalTokens: cur.totalTokens + (usage.totalTokens || 0),
      inputTokens: cur.inputTokens + (usage.inputTokens || 0),
      outputTokens: cur.outputTokens + (usage.outputTokens || 0),
      totalUsd: cur.totalUsd + (usage.costUsd ?? 0),
      totalIdr: cur.totalIdr + (usage.costIdr ?? 0),
      requests: cur.requests + 1,
      lastProvider: usage.provider,
      lastModel: usage.model,
      updatedAt: new Date().toISOString(),
    };
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
    fs.renameSync(tmp, file);
  } catch {
  }
}

export type OpenRouterCredits = {
  totalCreditsUsd: number;
  totalUsageUsd: number;
  remainingUsd: number;
  remainingIdr: number;
};

export async function fetchOpenRouterCredits(
  apiKey: string | undefined,
  exchangeRateIdr = 16200,
): Promise<OpenRouterCredits | null> {
  const key = apiKey?.trim();
  if (!key) return null;
  try {
    const res = await fetch("https://openrouter.ai/api/v1/credits", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { total_credits?: number; total_usage?: number } };
    const totalCreditsUsd = Number(json?.data?.total_credits);
    const totalUsageUsd = Number(json?.data?.total_usage);
    if (!Number.isFinite(totalCreditsUsd) || !Number.isFinite(totalUsageUsd)) return null;
    const remainingUsd = Math.max(0, totalCreditsUsd - totalUsageUsd);
    return {
      totalCreditsUsd,
      totalUsageUsd,
      remainingUsd,
      remainingIdr: remainingUsd * exchangeRateIdr,
    };
  } catch {
    return null;
  }
}
