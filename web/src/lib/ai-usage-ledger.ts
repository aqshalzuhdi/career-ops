import fs from "node:fs";
import path from "node:path";
import type { DirectAiUsage } from "@/lib/direct-ai";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { enqueueMysqlSpool, ensureMysqlSpoolWorker } from "@/lib/mysql-spool";
import { recordErrorLog } from "@/lib/error-logger";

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

function resolveTargetUsername(dataDir: string, username?: string): string {
  const explicit = String(username || "").trim().toLowerCase();
  if (explicit) return explicit;
  const resolved = path.resolve(dataDir);
  const base = path.basename(resolved).trim().toLowerCase();
  if (base === "data") {
    const parent = path.basename(path.dirname(resolved)).trim().toLowerCase();
    if (parent && parent !== "users") return parent;
  }
  return base || "local";
}

export function readUserAiUsage(dataDir: string): AiUsageSummary {
  try {
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ ledgerPath(dataDir), "utf8");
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

function writeLocalAiUsage(dataDir: string, next: AiUsageSummary): void {
  try {
    const file = ledgerPath(dataDir);
    fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(next, null, 2), "utf8");
    fs.renameSync(/*turbopackIgnore: true*/ tmp, file);
  } catch {
  }
}

export async function readUserAiUsageAsync(dataDir: string, username?: string): Promise<AiUsageSummary> {
  if (!isMysqlEnabled()) {
    return readUserAiUsage(dataDir);
  }
  const target = resolveTargetUsername(dataDir, username);
  try {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, last_provider, last_model, updated_at FROM co_ai_usage WHERE username = ? LIMIT 1",
      [target],
    );
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    if (!row) {
      const local = readUserAiUsage(dataDir);
      if (local.requests > 0 || local.totalTokens > 0) {
        await pool.execute(
          `INSERT IGNORE INTO co_ai_usage (username, total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, last_provider, last_model, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            target,
            local.totalTokens,
            local.inputTokens,
            local.outputTokens,
            local.totalUsd,
            local.totalIdr,
            local.requests,
            local.lastProvider,
            local.lastModel,
            local.updatedAt,
          ],
        );
      }
      return local;
    }
    return {
      totalTokens: Number(row.total_tokens || 0),
      inputTokens: Number(row.input_tokens || 0),
      outputTokens: Number(row.output_tokens || 0),
      totalUsd: Number(row.total_usd || 0),
      totalIdr: Number(row.total_idr || 0),
      requests: Number(row.requests || 0),
      lastProvider: typeof row.last_provider === "string" ? row.last_provider : "",
      lastModel: typeof row.last_model === "string" ? row.last_model : "",
      updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
    };
  } catch {
    return readUserAiUsage(dataDir);
  }
}

export async function recordUserAiUsageAsync(
  dataDir: string,
  usage: DirectAiUsage,
  username?: string,
): Promise<void> {
  const nowIso = new Date().toISOString();
  const inTok = Number(usage.inputTokens || 0);
  const outTok = Number(usage.outputTokens || 0);
  const totTok = Number(usage.totalTokens || 0);
  const costUsd = Number(usage.costUsd ?? 0);
  const costIdr = Number(usage.costIdr ?? 0);

  if (isMysqlEnabled()) {
    const target = resolveTargetUsername(dataDir, username);
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO co_ai_usage (username, total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, last_provider, last_model, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           total_tokens = total_tokens + VALUES(total_tokens),
           input_tokens = input_tokens + VALUES(input_tokens),
           output_tokens = output_tokens + VALUES(output_tokens),
           total_usd = total_usd + VALUES(total_usd),
           total_idr = total_idr + VALUES(total_idr),
           requests = requests + 1,
           last_provider = VALUES(last_provider),
           last_model = VALUES(last_model),
           updated_at = VALUES(updated_at)`,
        [target, totTok, inTok, outTok, costUsd, costIdr, usage.provider, usage.model, nowIso],
      );
      return;
    } catch (err) {
      ensureMysqlSpoolWorker();
      enqueueMysqlSpool({
        type: "ai_usage",
        payload: {
          username: target,
          totalTokens: totTok,
          inputTokens: inTok,
          outputTokens: outTok,
          costUsd,
          costIdr,
          provider: usage.provider,
          model: usage.model,
          updatedAt: nowIso,
        },
      });
      void recordErrorLog({
        username: target,
        source: "mysql",
        method: "INSERT",
        path: "co_ai_usage",
        status: 500,
        error: err,
        context: { provider: usage.provider, model: usage.model },
      });
    }
  }

  const cur = readUserAiUsage(dataDir);
  writeLocalAiUsage(dataDir, {
    totalTokens: cur.totalTokens + totTok,
    inputTokens: cur.inputTokens + inTok,
    outputTokens: cur.outputTokens + outTok,
    totalUsd: cur.totalUsd + costUsd,
    totalIdr: cur.totalIdr + costIdr,
    requests: cur.requests + 1,
    lastProvider: usage.provider,
    lastModel: usage.model,
    updatedAt: nowIso,
  });
}

export function recordUserAiUsage(dataDir: string, usage: DirectAiUsage, username?: string): void {
  if (isMysqlEnabled()) {
    void recordUserAiUsageAsync(dataDir, usage, username);
    return;
  }
  const cur = readUserAiUsage(dataDir);
  writeLocalAiUsage(dataDir, {
    totalTokens: cur.totalTokens + (usage.totalTokens || 0),
    inputTokens: cur.inputTokens + (usage.inputTokens || 0),
    outputTokens: cur.outputTokens + (usage.outputTokens || 0),
    totalUsd: cur.totalUsd + (usage.costUsd ?? 0),
    totalIdr: cur.totalIdr + (usage.costIdr ?? 0),
    requests: cur.requests + 1,
    lastProvider: usage.provider,
    lastModel: usage.model,
    updatedAt: new Date().toISOString(),
  });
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
