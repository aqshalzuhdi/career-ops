import fs from "node:fs";
import path from "node:path";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { enqueueMysqlSpool, ensureMysqlSpoolWorker, getMysqlSpoolCount } from "@/lib/mysql-spool";

export type ErrorLogEntry = {
  ts: string;
  requestId?: string | null;
  username: string;
  ip: string;
  source: string;
  method: string;
  path: string;
  status: number;
  errorName: string;
  errorMessage: string;
  fileName?: string | null;
  lineNumber?: number | null;
  columnNumber?: number | null;
  functionName?: string | null;
  stackTrace?: string | null;
  contextJson?: string | null;
};

export type ErrorLogQuery = {
  page?: number;
  pageSize?: number;
  q?: string;
  source?: string;
  requestId?: string;
};

export type ErrorLogPage = {
  logs: ErrorLogEntry[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  sources: string[];
  spoolPending: number;
};

function errorLogFilePath(): string {
  return path.join(resolveCodeRoot(process.cwd(), process.env), ".ui-error.log");
}

export function redactSecrets(input: string): string {
  return String(input || "")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[REDACTED]")
    .replace(/(cops_(?:tok|sid)_[A-Za-z0-9_-]+)/gi, "[REDACTED_TOKEN]")
    .replace(/(sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{12,})/g, "[REDACTED_KEY]")
    .replace(/([?&](?:token|api_token|apiKey|callbackToken|password)=)[^&\s]+/gi, "$1[REDACTED]");
}

function parseStackFrame(line: string): {
  functionName: string | null;
  fileName: string | null;
  lineNumber: number | null;
  columnNumber: number | null;
} | null {
  const trimmed = line.trim();
  const m1 = trimmed.match(/^at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?$/);
  if (!m1) return null;
  return {
    functionName: m1[1] ? m1[1].trim() : null,
    fileName: m1[2] ? m1[2].trim() : null,
    lineNumber: Number.isFinite(Number(m1[3])) ? Number(m1[3]) : null,
    columnNumber: Number.isFinite(Number(m1[4])) ? Number(m1[4]) : null,
  };
}

export function parseErrorLocation(err: unknown): {
  errorName: string;
  errorMessage: string;
  fileName: string | null;
  lineNumber: number | null;
  columnNumber: number | null;
  functionName: string | null;
  stackTrace: string | null;
} {
  if (err instanceof Error) {
    const stack = redactSecrets(err.stack || "");
    const lines = stack.split(/\r?\n/).slice(1);
    let best: ReturnType<typeof parseStackFrame> = null;
    let fallback: ReturnType<typeof parseStackFrame> = null;
    for (const line of lines) {
      const parsed = parseStackFrame(line);
      if (!parsed || !parsed.fileName) continue;
      if (!fallback) fallback = parsed;
      const f = parsed.fileName;
      if (
        !f.includes("node_modules") &&
        !f.startsWith("node:") &&
        (f.includes("src/") || f.includes("scripts/") || f.includes("career-ops"))
      ) {
        best = parsed;
        break;
      }
    }
    const chosen = best || fallback;
    return {
      errorName: String(err.name || "Error").slice(0, 128),
      errorMessage: redactSecrets(String(err.message || err.name || "Unknown error")).slice(0, 1000),
      fileName: chosen?.fileName ? chosen.fileName.slice(0, 300) : null,
      lineNumber: chosen?.lineNumber ?? null,
      columnNumber: chosen?.columnNumber ?? null,
      functionName: chosen?.functionName ? chosen.functionName.slice(0, 160) : null,
      stackTrace: stack ? stack.slice(0, 16000) : null,
    };
  }
  const msg = redactSecrets(typeof err === "string" ? err : JSON.stringify(err ?? "Unknown error"));
  return {
    errorName: "Error",
    errorMessage: msg.slice(0, 1000),
    fileName: null,
    lineNumber: null,
    columnNumber: null,
    functionName: null,
    stackTrace: null,
  };
}

export async function recordErrorLog(input: {
  requestId?: string | null;
  username?: string;
  ip?: string;
  source?: string;
  method?: string;
  path?: string;
  status?: number;
  error: unknown;
  context?: Record<string, unknown>;
}): Promise<void> {
  const loc = parseErrorLocation(input.error);
  const payload = {
    ts: new Date().toISOString(),
    requestId: input.requestId ? String(input.requestId).slice(0, 64) : null,
    username: String(input.username || "system").slice(0, 64),
    ip: String(input.ip || "-").slice(0, 128),
    source: String(input.source || "api").slice(0, 32),
    method: String(input.method || "GET").slice(0, 16),
    path: String(input.path || "/").slice(0, 300),
    status: Number(input.status || 500),
    errorName: loc.errorName,
    errorMessage: loc.errorMessage,
    fileName: loc.fileName,
    lineNumber: loc.lineNumber,
    columnNumber: loc.columnNumber,
    functionName: loc.functionName,
    stackTrace: loc.stackTrace,
    contextJson: input.context ? redactSecrets(JSON.stringify(input.context)).slice(0, 8000) : null,
  };

  if (isMysqlEnabled()) {
    ensureMysqlSpoolWorker();
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO co_error_logs (ts, request_id, username, ip, source, method, path, status, error_name, error_message, file_name, line_number, column_number, function_name, stack_trace, context_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          payload.ts,
          payload.requestId,
          payload.username,
          payload.ip,
          payload.source,
          payload.method,
          payload.path,
          payload.status,
          payload.errorName,
          payload.errorMessage,
          payload.fileName,
          payload.lineNumber,
          payload.columnNumber,
          payload.functionName,
          payload.stackTrace,
          payload.contextJson,
        ],
      );
      return;
    } catch {
      enqueueMysqlSpool({ type: "error_log", payload });
      return;
    }
  }

  try {
    const file = errorLogFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(payload) + "\n", "utf8");
    const stat = fs.statSync(file);
    if (stat.size > 5 * 1024 * 1024) {
      const lines = fs.readFileSync(file, "utf8").trim().split(/\r?\n/).filter(Boolean);
      fs.writeFileSync(file, lines.slice(-5000).join("\n") + "\n", "utf8");
    }
  } catch {
  }
}

function mapErrorRow(r: Record<string, unknown>): ErrorLogEntry {
  return {
    ts: String(r.ts || ""),
    requestId: r.request_id ? String(r.request_id) : null,
    username: String(r.username || "system"),
    ip: String(r.ip || "-"),
    source: String(r.source || "api"),
    method: String(r.method || "GET"),
    path: String(r.path || "/"),
    status: Number(r.status || 500),
    errorName: String(r.error_name || "Error"),
    errorMessage: String(r.error_message || ""),
    fileName: r.file_name ? String(r.file_name) : null,
    lineNumber: typeof r.line_number === "number" ? r.line_number : null,
    columnNumber: typeof r.column_number === "number" ? r.column_number : null,
    functionName: r.function_name ? String(r.function_name) : null,
    stackTrace: r.stack_trace ? String(r.stack_trace) : null,
    contextJson: r.context_json ? String(r.context_json) : null,
  };
}

export async function readErrorLogs(query: ErrorLogQuery = {}): Promise<ErrorLogPage> {
  const pageSize = Math.max(1, Math.min(200, Math.floor(query.pageSize || 10)));
  const reqPage = Math.max(1, Math.floor(query.page || 1));
  const q = String(query.q || "").trim().toLowerCase();
  const source = String(query.source || "").trim();
  const requestId = String(query.requestId || "").trim();
  const spoolPending = getMysqlSpoolCount();

  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const where: string[] = [];
    const params: unknown[] = [];
    if (source && source !== "ALL") {
      where.push("source = ?");
      params.push(source);
    }
    if (requestId) {
      where.push("request_id = ?");
      params.push(requestId);
    }
    if (q) {
      const like = `%${q}%`;
      where.push(
        "(LOWER(username) LIKE ? OR LOWER(path) LIKE ? OR LOWER(error_message) LIKE ? OR LOWER(COALESCE(file_name, '')) LIKE ? OR LOWER(COALESCE(request_id, '')) LIKE ?)",
      );
      params.push(like, like, like, like, like);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const [countRows] = await pool.query(`SELECT COUNT(*) AS cnt FROM co_error_logs ${whereSql}`, params);
    const total = Array.isArray(countRows) && countRows[0] ? Number((countRows[0] as Record<string, unknown>).cnt || 0) : 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(reqPage, totalPages);
    const offset = (page - 1) * pageSize;
    const [rows] = await pool.query(
      `SELECT ts, request_id, username, ip, source, method, path, status, error_name, error_message, file_name, line_number, column_number, function_name, stack_trace, context_json
       FROM co_error_logs ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, offset],
    );
    const [srcRows] = await pool.query("SELECT DISTINCT source FROM co_error_logs ORDER BY source ASC");
    const sources = Array.isArray(srcRows)
      ? (srcRows as Array<Record<string, unknown>>).map((r) => String(r.source || "")).filter(Boolean)
      : [];
    return {
      logs: Array.isArray(rows) ? (rows as Array<Record<string, unknown>>).map(mapErrorRow) : [],
      total,
      page,
      pageSize,
      totalPages,
      sources,
      spoolPending,
    };
  }

  const file = errorLogFilePath();
  if (!fs.existsSync(file)) {
    return { logs: [], total: 0, page: 1, pageSize, totalPages: 1, sources: [], spoolPending };
  }
  const lines = fs.readFileSync(file, "utf8").trim().split(/\r?\n/).filter(Boolean);
  const allItems: ErrorLogEntry[] = [];
  const srcSet = new Set<string>();
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const item = JSON.parse(lines[i]) as ErrorLogEntry;
      if (item.source) srcSet.add(item.source);
      if (source && source !== "ALL" && item.source !== source) continue;
      if (requestId && item.requestId !== requestId) continue;
      if (q) {
        const hay = `${item.username} ${item.path} ${item.errorMessage} ${item.fileName || ""} ${item.requestId || ""}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      allItems.push(item);
    } catch {
    }
  }
  const total = allItems.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(reqPage, totalPages);
  const start = (page - 1) * pageSize;
  return {
    logs: allItems.slice(start, start + pageSize),
    total,
    page,
    pageSize,
    totalPages,
    sources: Array.from(srcSet).sort(),
    spoolPending,
  };
}

export async function clearErrorLogs(): Promise<void> {
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.query("TRUNCATE TABLE co_error_logs");
    return;
  }
  const file = errorLogFilePath();
  if (fs.existsSync(file)) {
    fs.writeFileSync(file, "", "utf8");
  }
}
