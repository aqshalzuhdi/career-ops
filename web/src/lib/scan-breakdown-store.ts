import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { recordErrorLog } from "@/lib/error-logger";
import {
  downloadScanBreakdownBackupFromU3,
  isU3Enabled,
  uploadScanBreakdownBackupToU3,
} from "@/lib/u3-storage";

export type ScanBreakdownRow = {
  id?: number;
  runId: string;
  jobId: string;
  username: string;
  company: string;
  title: string;
  location: string;
  portal: string;
  url: string;
  status: string;
  reason: string;
  createdAt?: string;
};

export type ScanBreakdownQueryResult = {
  total: number;
  page: number;
  pageSize: number;
  items: ScanBreakdownRow[];
  portals: string[];
  counts: {
    all: number;
    added: number;
    skipped_title: number;
    skipped_location: number;
    skipped_age: number;
    skipped_dup: number;
  };
  source: "mysql" | "local" | "u3" | "none";
};

function safeSegment(value: string): string {
  return String(value || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 120);
}

function safeUsername(username: string): string {
  return String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase().slice(0, 64);
}

function safeHttpUrl(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const parsed = new URL(s);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return "";
  } catch {
    return "";
  }
}

function localBreakdownPath(username: string, runId: string): string {
  const root = resolveCodeRoot(process.cwd(), process.env);
  return path.join(root, "users", safeUsername(username), ".career-ops-web", "scan-breakdowns", `${safeSegment(runId)}.json`);
}

function writeLocalBreakdownAtomic(username: string, runId: string, rows: ScanBreakdownRow[]): void {
  const file = localBreakdownPath(username, runId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify({ runId, updatedAt: new Date().toISOString(), rows }, null, 0), "utf8");
    fs.renameSync(tmp, file);
  } finally {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
    }
  }
}

function readLocalBreakdown(username: string, runId: string): ScanBreakdownRow[] | null {
  const file = localBreakdownPath(username, runId);
  try {
    if (!fs.existsSync(file)) return null;
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { rows?: ScanBreakdownRow[] };
    return Array.isArray(raw?.rows) ? raw.rows : null;
  } catch {
    return null;
  }
}

export async function saveScanBreakdown(params: {
  username: string;
  jobId: string;
  runId: string;
  rows: ScanBreakdownRow[];
}): Promise<{ savedCount: number; source: "mysql" | "local" | "u3" }> {
  const username = safeUsername(params.username);
  const jobId = safeSegment(params.jobId);
  const runId = safeSegment(params.runId);
  if (!username || !jobId || !runId || !Array.isArray(params.rows) || params.rows.length === 0) {
    return { savedCount: 0, source: "local" };
  }

  const normalized: ScanBreakdownRow[] = params.rows.slice(0, 2000).map((r) => ({
    runId,
    jobId,
    username,
    company: String(r.company || "").trim().slice(0, 255),
    title: String(r.title || "").trim().slice(0, 500),
    location: String(r.location || "").trim().slice(0, 255),
    portal: String(r.portal || "").trim().slice(0, 255),
    url: safeHttpUrl(r.url).slice(0, 2000),
    status: String(r.status || "skipped_title").trim().slice(0, 32),
    reason: String(r.reason || "").trim().slice(0, 255),
  }));

  let savedToMysql = false;
  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      if (pool) {
        const chunkSize = 200;
        for (let i = 0; i < normalized.length; i += chunkSize) {
          const chunk = normalized.slice(i, i + chunkSize);
          const placeholders = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
          const values: unknown[] = [];
          for (const row of chunk) {
            values.push(
              row.runId,
              row.jobId,
              row.username,
              row.company,
              row.title,
              row.location,
              row.portal,
              row.url || null,
              row.status,
              row.reason,
            );
          }
          await pool.query(
            `INSERT INTO co_scheduled_scan_breakdowns
              (run_id, job_id, username, company, title, location, portal, url, status, reason)
             VALUES ${placeholders}`,
            values,
          );
        }
        savedToMysql = true;
      }
    } catch (err) {
      void recordErrorLog({
        source: "scan-breakdown-store",
        username,
        error: err,
        context: { operation: "save_mysql", runId, jobId, rowCount: normalized.length },
      });
    }
  }

  let savedToU3 = false;
  if (isU3Enabled()) {
    try {
      savedToU3 = await uploadScanBreakdownBackupToU3(
        username,
        runId,
        JSON.stringify({ runId, jobId, username, updatedAt: new Date().toISOString(), rows: normalized }),
      );
    } catch {
      savedToU3 = false;
    }
  }

  if (!savedToMysql) {
    try {
      writeLocalBreakdownAtomic(username, runId, normalized);
    } catch (err) {
      void recordErrorLog({
        source: "scan-breakdown-store",
        username,
        error: err,
        context: { operation: "save_local_fallback", runId, jobId },
      });
    }
  }

  return {
    savedCount: normalized.length,
    source: savedToMysql ? "mysql" : savedToU3 ? "u3" : "local",
  };
}

function filterAndPaginateRows(
  rows: ScanBreakdownRow[],
  opts: { page: number; pageSize: number; q: string; status: string; portal: string },
): Omit<ScanBreakdownQueryResult, "source"> {
  const counts = {
    all: rows.length,
    added: 0,
    skipped_title: 0,
    skipped_location: 0,
    skipped_age: 0,
    skipped_dup: 0,
  };
  const portalSet = new Set<string>();
  for (const r of rows) {
    if (r.portal) portalSet.add(r.portal);
    if (r.status === "added") counts.added += 1;
    else if (r.status === "skipped_title") counts.skipped_title += 1;
    else if (r.status === "skipped_location") counts.skipped_location += 1;
    else if (r.status === "skipped_age") counts.skipped_age += 1;
    else if (r.status === "skipped_dup") counts.skipped_dup += 1;
  }

  const qLower = opts.q.trim().toLowerCase();
  const statusFilter = opts.status.trim().toLowerCase();
  const portalFilter = opts.portal.trim().toLowerCase();

  const filtered = rows.filter((r) => {
    if (statusFilter && statusFilter !== "all" && r.status.toLowerCase() !== statusFilter) return false;
    if (portalFilter && r.portal.toLowerCase() !== portalFilter) return false;
    if (qLower) {
      const hay = `${r.company} ${r.title} ${r.location} ${r.portal} ${r.reason} ${r.status}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const pageSize = Math.min(100, Math.max(5, opts.pageSize));
  const page = Math.max(1, opts.page);
  const start = (page - 1) * pageSize;
  return {
    total,
    page,
    pageSize,
    items: filtered.slice(start, start + pageSize),
    portals: [...portalSet].sort((a, b) => a.localeCompare(b)),
    counts,
  };
}

export async function queryScanBreakdown(params: {
  username: string;
  jobId?: string;
  runId: string;
  page?: number;
  pageSize?: number;
  q?: string;
  status?: string;
  portal?: string;
}): Promise<ScanBreakdownQueryResult> {
  const username = safeUsername(params.username);
  const jobId = safeSegment(params.jobId || "");
  const runId = safeSegment(params.runId);
  const opts = {
    page: Math.max(1, Number(params.page) || 1),
    pageSize: Math.min(100, Math.max(5, Number(params.pageSize) || 25)),
    q: String(params.q || ""),
    status: String(params.status || "all"),
    portal: String(params.portal || ""),
  };

  if (isMysqlEnabled() && username && runId) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      if (pool) {
        let targetUser = username;
        let [countRows] = await pool.query(
          `SELECT status, COUNT(*) AS cnt FROM co_scheduled_scan_breakdowns WHERE run_id = ? AND username = ? GROUP BY status`,
          [runId, targetUser],
        );
        let countsArr = Array.isArray(countRows) ? (countRows as Array<{ status: string; cnt: number }>) : [];
        if (countsArr.length === 0 && targetUser !== "default" && jobId) {
          const [legacyRows] = await pool.query(
            `SELECT status, COUNT(*) AS cnt FROM co_scheduled_scan_breakdowns WHERE run_id = ? AND job_id = ? AND username = 'default' GROUP BY status`,
            [runId, jobId],
          );
          const legacyArr = Array.isArray(legacyRows) ? (legacyRows as Array<{ status: string; cnt: number }>) : [];
          if (legacyArr.length > 0) {
            targetUser = "default";
            countsArr = legacyArr;
          }
        }
        if (countsArr.length > 0) {
          const counts = { all: 0, added: 0, skipped_title: 0, skipped_location: 0, skipped_age: 0, skipped_dup: 0 };
          for (const cr of countsArr) {
            const n = Number(cr.cnt) || 0;
            counts.all += n;
            if (cr.status === "added") counts.added += n;
            else if (cr.status === "skipped_title") counts.skipped_title += n;
            else if (cr.status === "skipped_location") counts.skipped_location += n;
            else if (cr.status === "skipped_age") counts.skipped_age += n;
            else if (cr.status === "skipped_dup") counts.skipped_dup += n;
          }

          const [portalRows] = await pool.query(
            `SELECT DISTINCT portal FROM co_scheduled_scan_breakdowns WHERE run_id = ? AND username = ? AND portal <> '' ORDER BY portal ASC`,
            [runId, targetUser],
          );
          const portals = Array.isArray(portalRows)
            ? (portalRows as Array<{ portal: string }>).map((p) => p.portal)
            : [];

          const where: string[] = ["run_id = ?", "username = ?"];
          const args: unknown[] = [runId, targetUser];
          if (opts.status && opts.status !== "all") {
            where.push("status = ?");
            args.push(opts.status);
          }
          if (opts.portal.trim()) {
            where.push("portal = ?");
            args.push(opts.portal.trim());
          }
          if (opts.q.trim()) {
            const like = `%${opts.q.trim()}%`;
            where.push("(company LIKE ? OR title LIKE ? OR location LIKE ? OR portal LIKE ? OR reason LIKE ?)");
            args.push(like, like, like, like, like);
          }

          const whereSql = where.join(" AND ");
          const [totalRows] = await pool.query(
            `SELECT COUNT(*) AS total FROM co_scheduled_scan_breakdowns WHERE ${whereSql}`,
            args,
          );
          const total = Number((Array.isArray(totalRows) && (totalRows[0] as { total?: number })?.total) || 0);
          const offset = (opts.page - 1) * opts.pageSize;

          const [dataRows] = await pool.query(
            `SELECT id, run_id AS runId, job_id AS jobId, username, company, title, location, portal, COALESCE(url, '') AS url, status, reason, created_at AS createdAt
             FROM co_scheduled_scan_breakdowns
             WHERE ${whereSql}
             ORDER BY id ASC
             LIMIT ? OFFSET ?`,
            [...args, opts.pageSize, offset],
          );

          return {
            total,
            page: opts.page,
            pageSize: opts.pageSize,
            items: Array.isArray(dataRows) ? (dataRows as ScanBreakdownRow[]) : [],
            portals,
            counts,
            source: "mysql",
          };
        }
      }
    } catch (err) {
      void recordErrorLog({
        source: "scan-breakdown-store",
        username,
        error: err,
        context: { operation: "query_mysql", runId },
      });
    }
  }

  const localRows = readLocalBreakdown(username, runId) || (username !== "default" ? readLocalBreakdown("default", runId) : null);
  if (localRows) {
    return { ...filterAndPaginateRows(localRows, opts), source: "local" };
  }

  if (isU3Enabled()) {
    const raw = await downloadScanBreakdownBackupFromU3(username, runId);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { rows?: ScanBreakdownRow[] };
        if (Array.isArray(parsed?.rows)) {
          try {
            writeLocalBreakdownAtomic(username, runId, parsed.rows);
          } catch {
          }
          return { ...filterAndPaginateRows(parsed.rows, opts), source: "u3" };
        }
      } catch {
      }
    }
  }

  return {
    total: 0,
    page: opts.page,
    pageSize: opts.pageSize,
    items: [],
    portals: [],
    counts: { all: 0, added: 0, skipped_title: 0, skipped_location: 0, skipped_age: 0, skipped_dup: 0 },
    source: "none",
  };
}
