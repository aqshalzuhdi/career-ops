import fs from "node:fs";
import path from "node:path";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { recordErrorLog } from "@/lib/error-logger";

export interface PipelineTelemetryEntry {
  ts: string;
  username: string;
  slot: string;
  presetId: string;
  templateId: string;
  rawTokens: number;
  optimizedTokens: number;
  savedTokens: number;
  savedPercent: number;
  groundingScore?: number;
  slopScore?: number;
  guardrailBlocked?: boolean;
  rewrittenFields?: string[];
}

export interface PipelineTelemetrySummary {
  totalRuns: number;
  totalSavedTokens: number;
  avgSavedPercent: number;
  avgGroundingScore: number | null;
  avgSlopScore: number | null;
  blockedCount: number;
}

const MAX_TELEMETRY_ENTRIES = 200;

function telemetryFilePath(username: string): string {
  const safeUser = String(username || "local").replace(/[^a-zA-Z0-9._-]/g, "_") || "local";
  return path.join(resolveCodeRoot(process.cwd(), process.env), "users", safeUser, "data", "pipeline-telemetry.json");
}

function metaKey(username: string): string {
  const safeUser = String(username || "local").trim().toLowerCase() || "local";
  return `pipeline_telemetry:${safeUser}`;
}

export async function readPipelineTelemetry(username: string, limit = 50): Promise<PipelineTelemetryEntry[]> {
  let entries: PipelineTelemetryEntry[] = [];
  try {
    if (isMysqlEnabled()) {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      const [rows] = await pool.query("SELECT meta_value FROM co_meta WHERE meta_key = ?", [metaKey(username)]);
      const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
      if (row?.meta_value) {
        const parsed = typeof row.meta_value === "string" ? JSON.parse(row.meta_value) : row.meta_value;
        if (Array.isArray(parsed)) entries = parsed as PipelineTelemetryEntry[];
      }
    } else {
      const file = telemetryFilePath(username);
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
        if (Array.isArray(parsed)) entries = parsed as PipelineTelemetryEntry[];
      }
    }
  } catch (err) {
    void recordErrorLog({
      username,
      source: "telemetry",
      method: "READ",
      path: "co_meta/pipeline-telemetry",
      status: 500,
      error: err,
      context: { metaKey: metaKey(username) },
    });
    entries = [];
  }
  return entries.slice(0, Math.max(1, limit));
}

export async function recordPipelineTelemetry(entry: PipelineTelemetryEntry): Promise<void> {
  try {
    const existing = await readPipelineTelemetry(entry.username, MAX_TELEMETRY_ENTRIES);
    const next = [entry, ...existing].slice(0, MAX_TELEMETRY_ENTRIES);
    if (isMysqlEnabled()) {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.query(
        "INSERT INTO co_meta (meta_key, meta_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
        [metaKey(entry.username), JSON.stringify(next)],
      );
    } else {
      const file = telemetryFilePath(entry.username);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    }
  } catch (err) {
    void recordErrorLog({
      username: entry.username,
      source: "telemetry",
      method: "WRITE",
      path: "co_meta/pipeline-telemetry",
      status: 500,
      error: err,
      context: { metaKey: metaKey(entry.username), slot: entry.slot },
    });
  }
}

export async function updateLatestPipelineTelemetry(
  username: string,
  slot: string,
  patch: { groundingScore?: number; slopScore?: number; rewrittenFields?: string[] },
): Promise<void> {
  try {
    const existing = await readPipelineTelemetry(username, MAX_TELEMETRY_ENTRIES);
    const idx = existing.findIndex((e) => e.slot === slot && !e.guardrailBlocked);
    if (idx === -1) return;
    existing[idx] = {
      ...existing[idx],
      ...(typeof patch.groundingScore === "number" ? { groundingScore: patch.groundingScore } : {}),
      ...(typeof patch.slopScore === "number" ? { slopScore: patch.slopScore } : {}),
      ...(Array.isArray(patch.rewrittenFields) && patch.rewrittenFields.length > 0
        ? { rewrittenFields: patch.rewrittenFields }
        : {}),
    };
    if (isMysqlEnabled()) {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.query(
        "INSERT INTO co_meta (meta_key, meta_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
        [metaKey(username), JSON.stringify(existing)],
      );
    } else {
      const file = telemetryFilePath(username);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify(existing, null, 2)}\n`, "utf8");
    }
  } catch (err) {
    void recordErrorLog({
      username,
      source: "telemetry",
      method: "UPDATE",
      path: "co_meta/pipeline-telemetry",
      status: 500,
      error: err,
      context: { metaKey: metaKey(username), slot },
    });
  }
}

export function summarizePipelineTelemetry(entries: PipelineTelemetryEntry[]): PipelineTelemetrySummary {
  if (!entries.length) {
    return {
      totalRuns: 0,
      totalSavedTokens: 0,
      avgSavedPercent: 0,
      avgGroundingScore: null,
      avgSlopScore: null,
      blockedCount: 0,
    };
  }
  let totalSavedTokens = 0;
  let sumSavedPct = 0;
  let blockedCount = 0;
  const groundingScores: number[] = [];
  const slopScores: number[] = [];

  for (const e of entries) {
    totalSavedTokens += Number(e.savedTokens || 0);
    sumSavedPct += Number(e.savedPercent || 0);
    if (e.guardrailBlocked) blockedCount += 1;
    if (typeof e.groundingScore === "number") groundingScores.push(e.groundingScore);
    if (typeof e.slopScore === "number") slopScores.push(e.slopScore);
  }

  return {
    totalRuns: entries.length,
    totalSavedTokens,
    avgSavedPercent: Math.round(sumSavedPct / entries.length),
    avgGroundingScore: groundingScores.length
      ? Math.round(groundingScores.reduce((a, b) => a + b, 0) / groundingScores.length)
      : null,
    avgSlopScore: slopScores.length
      ? Math.round(slopScores.reduce((a, b) => a + b, 0) / slopScores.length)
      : null,
    blockedCount,
  };
}
