import fs from "node:fs";
import path from "node:path";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";

export type SpoolRecord =
  | {
      type: "traffic_log";
      createdAt: string;
      attempts: number;
      payload: {
        ts: string;
        requestId: string | null;
        username: string;
        ip: string;
        category: string;
        method: string;
        path: string;
        status: number;
        detail: string;
        durationMs: number | null;
        userAgent: string | null;
        authType: string | null;
        tokenId: string | null;
        tokenName: string | null;
      };
    }
  | {
      type: "error_log";
      createdAt: string;
      attempts: number;
      payload: {
        ts: string;
        requestId: string | null;
        username: string;
        ip: string;
        source: string;
        method: string;
        path: string;
        status: number;
        errorName: string;
        errorMessage: string;
        fileName: string | null;
        lineNumber: number | null;
        columnNumber: number | null;
        functionName: string | null;
        stackTrace: string | null;
        contextJson: string | null;
      };
    }
  | {
      type: "ai_usage";
      createdAt: string;
      attempts: number;
      payload: {
        username: string;
        totalTokens: number;
        inputTokens: number;
        outputTokens: number;
        costUsd: number;
        costIdr: number;
        provider: string;
        model: string;
        requests?: number;
        costSource?: string;
        updatedAt: string;
      };
    };

const globalForSpool = globalThis as typeof globalThis & {
  __coMysqlSpoolTimer?: ReturnType<typeof setInterval>;
  __coMysqlSpoolFlushing?: boolean;
};

function spoolFilePath(): string {
  const root = resolveCodeRoot(process.cwd(), process.env);
  return path.join(root, ".mysql-spool.jsonl");
}

function writeSpoolLines(lines: string[]): void {
  const file = spoolFilePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, lines.length > 0 ? lines.join("\n") + "\n" : "", "utf8");
  fs.renameSync(tmp, file);
}

export function getMysqlSpoolCount(): number {
  try {
    const file = spoolFilePath();
    if (!fs.existsSync(file)) return 0;
    const raw = fs.readFileSync(file, "utf8").trim();
    if (!raw) return 0;
    return raw.split(/\r?\n/).filter(Boolean).length;
  } catch {
    return 0;
  }
}

export function ensureMysqlSpoolWorker(): void {
  if (globalForSpool.__coMysqlSpoolTimer) return;
  const timer = setInterval(() => {
    void flushMysqlSpool();
  }, 15_000);
  if (typeof timer.unref === "function") timer.unref();
  globalForSpool.__coMysqlSpoolTimer = timer;
}

export function enqueueMysqlSpool(
  item: Omit<SpoolRecord, "createdAt" | "attempts">,
): void {
  try {
    const file = spoolFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const full: SpoolRecord = {
      ...item,
      createdAt: new Date().toISOString(),
      attempts: 0,
    } as SpoolRecord;
    fs.appendFileSync(file, JSON.stringify(full) + "\n", "utf8");
    const stat = fs.statSync(file);
    if (stat.size > 10 * 1024 * 1024) {
      const lines = fs.readFileSync(file, "utf8").trim().split(/\r?\n/).filter(Boolean);
      writeSpoolLines(lines.slice(-10_000));
    }
    ensureMysqlSpoolWorker();
  } catch (err) {
    console.error("[mysql-spool] Failed to write spool:", err instanceof Error ? err.message : err);
  }
}

function clampStr(v: string | null | undefined, max: number): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v);
  return s.length > max ? s.slice(0, max) : s;
}

async function replaySpoolRecord(rec: SpoolRecord): Promise<void> {
  const pool = getMysqlPool();
  if (rec.type === "traffic_log") {
    const p = rec.payload;
    await pool.execute(
      `INSERT INTO co_traffic_logs (ts, request_id, username, ip, category, method, path, status, detail, duration_ms, user_agent, auth_type, token_id, token_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        clampStr(p.ts, 64),
        clampStr(p.requestId, 64),
        clampStr(p.username, 64) || "-",
        clampStr(p.ip, 128) || "-",
        clampStr(p.category, 32) || "API",
        clampStr(p.method, 16) || "GET",
        clampStr(p.path, 300) || "/",
        p.status,
        clampStr(p.detail, 300) || "",
        p.durationMs,
        p.userAgent,
        p.authType,
        p.tokenId,
        p.tokenName,
      ],
    );
    return;
  }
  if (rec.type === "error_log") {
    const p = rec.payload;
    await pool.execute(
      `INSERT INTO co_error_logs (ts, request_id, username, ip, source, method, path, status, error_name, error_message, file_name, line_number, column_number, function_name, stack_trace, context_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        clampStr(p.ts, 64),
        clampStr(p.requestId, 64),
        clampStr(p.username, 64) || "-",
        clampStr(p.ip, 128) || "-",
        clampStr(p.source, 32) || "api",
        clampStr(p.method, 16) || "GET",
        clampStr(p.path, 300) || "/",
        p.status,
        p.errorName,
        p.errorMessage,
        p.fileName,
        p.lineNumber,
        p.columnNumber,
        p.functionName,
        p.stackTrace,
        p.contextJson,
      ],
    );
    return;
  }
  if (rec.type === "ai_usage") {
    const p = rec.payload;
    const reqCount = Math.max(1, Number(p.requests || 1));
    await pool.execute(
      `INSERT INTO co_ai_usage (username, total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, last_provider, last_model, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         total_tokens = total_tokens + VALUES(total_tokens),
         input_tokens = input_tokens + VALUES(input_tokens),
         output_tokens = output_tokens + VALUES(output_tokens),
         total_usd = total_usd + VALUES(total_usd),
         total_idr = total_idr + VALUES(total_idr),
         requests = requests + VALUES(requests),
         last_provider = VALUES(last_provider),
         last_model = VALUES(last_model),
         updated_at = VALUES(updated_at)`,
      [
        p.username,
        p.totalTokens,
        p.inputTokens,
        p.outputTokens,
        p.costUsd,
        p.costIdr,
        reqCount,
        p.provider,
        p.model,
        p.updatedAt,
      ],
    );
    await pool.execute(
      `INSERT INTO co_ai_usage_models (username, provider, model, total_tokens, input_tokens, output_tokens, total_usd, total_idr, requests, cost_source, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         total_tokens = total_tokens + VALUES(total_tokens),
         input_tokens = input_tokens + VALUES(input_tokens),
         output_tokens = output_tokens + VALUES(output_tokens),
         total_usd = total_usd + VALUES(total_usd),
         total_idr = total_idr + VALUES(total_idr),
         requests = requests + VALUES(requests),
         cost_source = VALUES(cost_source),
         updated_at = VALUES(updated_at)`,
      [
        p.username,
        p.provider || "unknown",
        p.model || "unknown",
        p.totalTokens,
        p.inputTokens,
        p.outputTokens,
        p.costUsd,
        p.costIdr,
        reqCount,
        p.costSource || "estimated",
        p.updatedAt,
      ],
    );
  }
}

export async function flushMysqlSpool(): Promise<{ flushed: number; remaining: number }> {
  if (!isMysqlEnabled()) return { flushed: 0, remaining: getMysqlSpoolCount() };
  if (globalForSpool.__coMysqlSpoolFlushing) {
    return { flushed: 0, remaining: getMysqlSpoolCount() };
  }
  const file = spoolFilePath();
  if (!fs.existsSync(file)) return { flushed: 0, remaining: 0 };

  globalForSpool.__coMysqlSpoolFlushing = true;
  try {
    const raw = fs.readFileSync(file, "utf8").trim();
    if (!raw) return { flushed: 0, remaining: 0 };
    const lines = raw.split(/\r?\n/).filter(Boolean);
    await ensureMysqlSchema();

    let flushed = 0;
    const remainingLines: string[] = [];
    let aborted = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (aborted) {
        remainingLines.push(line);
        continue;
      }
      let rec: SpoolRecord | null = null;
      try {
        rec = JSON.parse(line) as SpoolRecord;
      } catch {
        continue;
      }
      try {
        await replaySpoolRecord(rec);
        flushed += 1;
      } catch (err) {
        const code = String((err as { code?: string })?.code || "");
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[mysql-spool] Replay failed (${rec.type}, ${code || "ERR"}): ${msg}`);
        const isConnErr =
          code === "ECONNREFUSED" ||
          code === "ETIMEDOUT" ||
          code === "PROTOCOL_CONNECTION_LOST" ||
          code === "ECONNRESET" ||
          code === "ER_CON_COUNT_ERROR";
        rec.attempts = (rec.attempts || 0) + 1;
        if (isConnErr) {
          remainingLines.push(JSON.stringify(rec));
          aborted = true;
        } else if (rec.attempts < 3) {
          remainingLines.push(JSON.stringify(rec));
        } else {
          console.error(`[mysql-spool] Dropping poison record after 3 attempts (${rec.type})`);
        }
      }
    }

    if (flushed > 0 || remainingLines.length !== lines.length) {
      writeSpoolLines(remainingLines);
    }
    return { flushed, remaining: remainingLines.length };
  } catch {
    return { flushed: 0, remaining: getMysqlSpoolCount() };
  } finally {
    globalForSpool.__coMysqlSpoolFlushing = false;
  }
}
