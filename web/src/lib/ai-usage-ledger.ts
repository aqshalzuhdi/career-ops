import fs from "node:fs";
import path from "node:path";
import type { DirectAiUsage } from "@/lib/direct-ai";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { enqueueMysqlSpool, ensureMysqlSpoolWorker } from "@/lib/mysql-spool";
import { recordErrorLog } from "@/lib/error-logger";
import { getActiveUserContext } from "@/lib/user-context";

export type AiCostSource = "provider" | "estimated" | "unpriced";

export type AiModelUsage = {
  provider: string;
  model: string;
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  totalUsd: number;
  totalIdr: number;
  requests: number;
  costSource: AiCostSource;
  updatedAt: string | null;
};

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
  byModel: AiModelUsage[];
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
  byModel: [],
};

function ledgerPath(dataDir: string): string {
  return path.join(dataDir, "data", "ai-usage.json");
}

function resolveTargetUsername(dataDir: string, username?: string): string {
  const explicit = String(username || "").trim().toLowerCase();
  if (explicit) return explicit;
  const ctxUser = getActiveUserContext()?.username?.trim().toLowerCase();
  if (ctxUser) return ctxUser;
  const resolved = path.resolve(dataDir);
  const base = path.basename(resolved).trim().toLowerCase();
  if (base === "data") {
    const parent = path.basename(path.dirname(resolved)).trim().toLowerCase();
    if (parent && parent !== "users") return parent;
  }
  return base || "local";
}

function normalizeCostSource(v: unknown): AiCostSource {
  if (v === "provider" || v === "estimated" || v === "unpriced") return v;
  return "estimated";
}

function normalizeByModel(raw: unknown): AiModelUsage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((m) => {
      const r = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
      return {
        provider: typeof r.provider === "string" ? r.provider : "unknown",
        model: typeof r.model === "string" ? r.model : "unknown",
        totalTokens: Number(r.totalTokens || 0),
        inputTokens: Number(r.inputTokens || 0),
        outputTokens: Number(r.outputTokens || 0),
        totalUsd: Number(r.totalUsd || 0),
        totalIdr: Number(r.totalIdr || 0),
        requests: Number(r.requests || 0),
        costSource: normalizeCostSource(r.costSource),
        updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : null,
      };
    })
    .sort((a, b) => b.totalTokens - a.totalTokens);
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
      byModel: normalizeByModel(parsed.byModel),
    };
  } catch {
    return { ...EMPTY_SUMMARY, byModel: [] };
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
    const [modelRows] = await pool.query(
      "SELECT provider, model, total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, cost_source, updated_at FROM co_ai_usage_models WHERE username = ? ORDER BY total_tokens DESC",
      [target],
    );
    const byModel: AiModelUsage[] = Array.isArray(modelRows)
      ? (modelRows as Array<Record<string, unknown>>).map((m) => ({
          provider: typeof m.provider === "string" ? m.provider : "unknown",
          model: typeof m.model === "string" ? m.model : "unknown",
          totalTokens: Number(m.total_tokens || 0),
          inputTokens: Number(m.input_tokens || 0),
          outputTokens: Number(m.output_tokens || 0),
          totalUsd: Number(m.total_usd || 0),
          totalIdr: Number(m.total_idr || 0),
          requests: Number(m.requests || 0),
          costSource: normalizeCostSource(m.cost_source),
          updatedAt: typeof m.updated_at === "string" ? m.updated_at : null,
        }))
      : [];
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
      byModel,
    };
  } catch {
    return readUserAiUsage(dataDir);
  }
}

function mergeLocalModelUsage(
  existing: AiModelUsage[],
  usage: DirectAiUsage,
  costSource: AiCostSource,
  nowIso: string,
): AiModelUsage[] {
  const prov = usage.provider || "unknown";
  const mod = usage.model || "unknown";
  const inTok = Number(usage.inputTokens || 0);
  const outTok = Number(usage.outputTokens || 0);
  const totTok = Number(usage.totalTokens || 0);
  const costUsd = Number(usage.costUsd ?? 0);
  const costIdr = Number(usage.costIdr ?? 0);
  const next = existing.map((m) => ({ ...m }));
  const hit = next.find((m) => m.provider === prov && m.model === mod);
  if (hit) {
    hit.totalTokens += totTok;
    hit.inputTokens += inTok;
    hit.outputTokens += outTok;
    hit.totalUsd += costUsd;
    hit.totalIdr += costIdr;
    hit.requests += 1;
    hit.costSource = costSource;
    hit.updatedAt = nowIso;
  } else {
    next.push({
      provider: prov,
      model: mod,
      totalTokens: totTok,
      inputTokens: inTok,
      outputTokens: outTok,
      totalUsd: costUsd,
      totalIdr: costIdr,
      requests: 1,
      costSource,
      updatedAt: nowIso,
    });
  }
  return next.sort((a, b) => b.totalTokens - a.totalTokens);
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
  const costSource: AiCostSource = usage.costSource || (usage.priced ? "estimated" : "unpriced");
  const provider = usage.provider || "unknown";
  const model = usage.model || "unknown";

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
        [target, totTok, inTok, outTok, costUsd, costIdr, provider, model, nowIso],
      );
      await pool.execute(
        `INSERT INTO co_ai_usage_models (username, provider, model, total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, cost_source, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
         ON DUPLICATE KEY UPDATE
           total_tokens = total_tokens + VALUES(total_tokens),
           input_tokens = input_tokens + VALUES(input_tokens),
           output_tokens = output_tokens + VALUES(output_tokens),
           total_usd = total_usd + VALUES(total_usd),
           total_idr = total_idr + VALUES(total_idr),
           requests = requests + 1,
           cost_source = VALUES(cost_source),
           updated_at = VALUES(updated_at)`,
        [target, provider, model, totTok, inTok, outTok, costUsd, costIdr, costSource, nowIso],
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
          provider,
          model,
          requests: 1,
          costSource,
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
        context: { provider, model },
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
    lastProvider: provider,
    lastModel: model,
    updatedAt: nowIso,
    byModel: mergeLocalModelUsage(cur.byModel, usage, costSource, nowIso),
  });
}

export function recordUserAiUsage(dataDir: string, usage: DirectAiUsage, username?: string): void {
  if (isMysqlEnabled()) {
    void recordUserAiUsageAsync(dataDir, usage, username);
    return;
  }
  const nowIso = new Date().toISOString();
  const costSource: AiCostSource = usage.costSource || (usage.priced ? "estimated" : "unpriced");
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
    updatedAt: nowIso,
    byModel: mergeLocalModelUsage(cur.byModel, usage, costSource, nowIso),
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
