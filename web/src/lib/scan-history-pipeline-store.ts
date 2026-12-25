import crypto from "node:crypto";
import fs from "node:fs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import {
  downloadPipelineBackupFromU3,
  downloadScanHistoryBackupFromU3,
  uploadPipelineBackupToU3,
  uploadScanHistoryBackupToU3,
} from "@/lib/u3-storage";

const BATCH_SIZE = 500;

export function normalizeSafeUsername(username?: string | null): string {
  const safe = String(username || "default").replace(/[^a-z0-9_-]/gi, "").toLowerCase().slice(0, 64);
  return safe || "default";
}

export function hashKey(raw: string): string {
  return crypto.createHash("sha256").update(String(raw || "").trim().toLowerCase()).digest("hex");
}

export interface ScanHistoryRow {
  urlHash: string;
  url: string;
  firstSeen: string;
  portal: string;
  title: string;
  company: string;
  status: string;
  location: string;
  language: string;
  listingKey: string;
  closesAt: string;
  rawLine: string;
}

export interface PipelineEntryRow {
  entryHash: string;
  url: string;
  section: string;
  done: number;
  company: string;
  title: string;
  location: string;
  rawLine: string;
}

export function parseScanHistoryTsv(content: string): ScanHistoryRow[] {
  const lines = String(content || "").split(/\r?\n/);
  let headers: string[] = [];
  const out: ScanHistoryRow[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const cols = line.split("\t");
    if (headers.length === 0 && cols[0].trim().toLowerCase() === "url") {
      headers = cols.map((h) => h.trim().toLowerCase());
      continue;
    }
    const get = (name: string, fallbackIdx: number): string => {
      if (headers.length > 0) {
        const idx = headers.indexOf(name);
        if (idx >= 0) return String(cols[idx] ?? "").trim();
      }
      return String(cols[fallbackIdx] ?? "").trim();
    };
    const url = get("url", 0);
    if (!url || url.toLowerCase() === "url") continue;
    out.push({
      urlHash: hashKey(url),
      url,
      firstSeen: get("first_seen", 1).slice(0, 32),
      portal: get("portal", 2).slice(0, 255),
      title: get("title", 3).slice(0, 500),
      company: get("company", 4).slice(0, 255),
      status: (get("status", 5) || "added").slice(0, 64),
      location: get("location", 6).slice(0, 255),
      language: get("language", 7).slice(0, 32),
      listingKey: get("listing_key", 8).slice(0, 255),
      closesAt: get("closes_at", 9).slice(0, 32),
      rawLine: line,
    });
  }
  return out;
}

export function parsePipelineMd(content: string): PipelineEntryRow[] {
  const lines = String(content || "").split(/\r?\n/);
  let section = "Pending";
  const out: PipelineEntryRow[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    const headingMatch = trimmed.match(/^##\s+(.+)$/);
    if (headingMatch) {
      section = headingMatch[1].trim().slice(0, 64) || "Pending";
      continue;
    }
    if (/^#\s+/.test(trimmed)) {
      section = "Pending";
      continue;
    }
    const rowMatch = trimmed.match(/^-\s*\[([ xX])\]\s*(.+)$/);
    if (!rowMatch) continue;
    const done = rowMatch[1].toLowerCase() === "x" ? 1 : 0;
    const body = rowMatch[2].trim();
    const urlMatch = body.match(/https?:\/\/[^\s|)]+/i);
    const url = urlMatch ? urlMatch[0] : "";
    const parts = body.split("|").map((p) => p.trim());
    const company = (parts.length >= 2 ? parts[1] : "").slice(0, 255);
    const title = (parts.length >= 3 ? parts[2] : "").slice(0, 500);
    const location = (parts.length >= 4 && !/^\w+:/.test(parts[3]) ? parts[3] : "").slice(0, 255);
    const entryHash = hashKey(url || body);
    out.push({
      entryHash,
      url,
      section,
      done,
      company,
      title,
      location,
      rawLine: trimmed,
    });
  }
  return out;
}

export async function syncScanHistoryFileToMysql(username: string, filePath: string): Promise<number> {
  if (!isMysqlEnabled() || !fs.existsSync(filePath)) return 0;
  const safeUser = normalizeSafeUsername(username);
  const rows = parseScanHistoryTsv(fs.readFileSync(filePath, "utf8"));
  if (rows.length === 0) return 0;

  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const now = Date.now();
  let total = 0;

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const chunk = rows.slice(i, i + BATCH_SIZE);
    const vals = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
    const params: Array<string | number | null> = [];
    for (const r of chunk) {
      params.push(
        safeUser,
        r.urlHash,
        r.url,
        r.firstSeen,
        r.portal,
        r.title,
        r.company,
        r.status,
        r.location,
        r.language,
        r.listingKey,
        r.closesAt,
        r.rawLine,
        now,
      );
    }
    await pool.execute(
      `INSERT INTO co_scan_history
         (username, url_hash, url, first_seen, portal, title, company, status, location, language, listing_key, closes_at, raw_line, updated_at)
       VALUES ${vals}
       ON DUPLICATE KEY UPDATE
         portal = VALUES(portal),
         title = VALUES(title),
         company = VALUES(company),
         status = VALUES(status),
         location = VALUES(location),
         language = VALUES(language),
         listing_key = VALUES(listing_key),
         closes_at = VALUES(closes_at),
         raw_line = VALUES(raw_line),
         updated_at = VALUES(updated_at)`,
      params,
    );
    total += chunk.length;
  }
  return total;
}

export async function syncPipelineFileToMysql(username: string, filePath: string): Promise<number> {
  if (!isMysqlEnabled() || !fs.existsSync(filePath)) return 0;
  const safeUser = normalizeSafeUsername(username);
  const rows = parsePipelineMd(fs.readFileSync(filePath, "utf8"));
  if (rows.length === 0) return 0;

  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const now = Date.now();
  let total = 0;

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const chunk = rows.slice(i, i + BATCH_SIZE);
    const vals = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
    const params: Array<string | number | null> = [];
    for (const r of chunk) {
      params.push(safeUser, r.entryHash, r.url, r.section, r.done, r.company, r.title, r.location, r.rawLine, now);
    }
    await pool.execute(
      `INSERT INTO co_pipeline_entries
         (username, entry_hash, url, section, done, company, title, location, raw_line, updated_at)
       VALUES ${vals}
       ON DUPLICATE KEY UPDATE
         section = VALUES(section),
         done = VALUES(done),
         company = VALUES(company),
         title = VALUES(title),
         location = VALUES(location),
         raw_line = VALUES(raw_line),
         updated_at = VALUES(updated_at)`,
      params,
    );
    total += chunk.length;
  }
  return total;
}

export async function setPipelineEntryDoneInMysql(username: string, url: string, done: boolean): Promise<void> {
  if (!isMysqlEnabled() || !url.trim()) return;
  const safeUser = normalizeSafeUsername(username);
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.execute(
    `UPDATE co_pipeline_entries
       SET done = ?, updated_at = ?
     WHERE username = ? AND entry_hash = ?`,
    [done ? 1 : 0, Date.now(), safeUser, hashKey(url)],
  );
}

export async function deleteScanHistoryByUrl(username: string, url: string): Promise<number> {
  if (!isMysqlEnabled() || !url.trim()) return 0;
  const safeUser = normalizeSafeUsername(username);
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [res] = await pool.execute(
    `DELETE FROM co_scan_history WHERE username = ? AND url_hash = ?`,
    [safeUser, hashKey(url)],
  );
  return Number((res as { affectedRows?: number })?.affectedRows ?? 0);
}

export async function deleteScanHistoryByPortal(username: string, portal: string): Promise<number> {
  if (!isMysqlEnabled() || !portal.trim()) return 0;
  const safeUser = normalizeSafeUsername(username);
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [res] = await pool.execute(
    `DELETE FROM co_scan_history WHERE username = ? AND LOWER(portal) = LOWER(?)`,
    [safeUser, portal.trim()],
  );
  return Number((res as { affectedRows?: number })?.affectedRows ?? 0);
}

const SCAN_HISTORY_HEADER = "url\tfirst_seen\tportal\ttitle\tcompany\tstatus\tlocation\tlanguage\tlisting_key\tcloses_at";
const READ_PAGE_SIZE = 5000;

export async function readScanHistoryWithFallback(
  username: string,
  localPath: string,
): Promise<{ content: string; source: "mysql" | "u3" | "local" | "none" }> {
  const safeUser = normalizeSafeUsername(username);
  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      const lines: string[] = [];
      let lastId = 0;
      while (true) {
        const [rows] = await pool.query(
          `SELECT id, url, first_seen, portal, title, company, status, location, language, listing_key, closes_at, raw_line
           FROM co_scan_history
           WHERE username = ? AND id > ?
           ORDER BY id ASC
           LIMIT ?`,
          [safeUser, lastId, READ_PAGE_SIZE],
        );
        if (!Array.isArray(rows) || rows.length === 0) break;
        for (const r of rows as Array<Record<string, unknown>>) {
          lastId = Number(r.id) || lastId;
          const raw = String(r.raw_line || "").trim();
          if (raw) {
            lines.push(raw);
          } else {
            lines.push([
              r.url, r.first_seen, r.portal, r.title, r.company,
              r.status, r.location, r.language, r.listing_key, r.closes_at,
            ].map((v) => String(v ?? "")).join("\t"));
          }
        }
        if (rows.length < READ_PAGE_SIZE) break;
      }
      if (lines.length > 0) {
        return { content: [SCAN_HISTORY_HEADER, ...lines].join("\n") + "\n", source: "mysql" };
      }
    } catch {
      // fallback to U3 -> local
    }
  }
  const u3Text = await downloadScanHistoryBackupFromU3(safeUser).catch(() => null);
  if (u3Text && u3Text.trim()) {
    return { content: u3Text, source: "u3" };
  }
  if (fs.existsSync(localPath)) {
    try {
      return { content: fs.readFileSync(localPath, "utf8"), source: "local" };
    } catch {
    }
  }
  return { content: "", source: "none" };
}

export async function readPipelineWithFallback(
  username: string,
  localPath: string,
): Promise<{ content: string; source: "mysql" | "u3" | "local" | "none" }> {
  const safeUser = normalizeSafeUsername(username);
  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      const bySection = new Map<string, string[]>();
      let lastId = 0;
      let rowCount = 0;
      while (true) {
        const [rows] = await pool.query(
          `SELECT id, section, done, raw_line
           FROM co_pipeline_entries
           WHERE username = ? AND id > ?
           ORDER BY id ASC
           LIMIT ?`,
          [safeUser, lastId, READ_PAGE_SIZE],
        );
        if (!Array.isArray(rows) || rows.length === 0) break;
        for (const r of rows as Array<Record<string, unknown>>) {
          lastId = Number(r.id) || lastId;
          const sec = String(r.section || "Pending").trim() || "Pending";
          const done = Number(r.done) === 1;
          let raw = String(r.raw_line || "").trim();
          if (raw) {
            raw = raw.replace(/^-\s*\[[ xX]\]/, done ? "- [x]" : "- [ ]");
            if (!bySection.has(sec)) bySection.set(sec, []);
            bySection.get(sec)!.push(raw);
            rowCount++;
          }
        }
        if (rows.length < READ_PAGE_SIZE) break;
      }
      if (rowCount > 0) {
        const out: string[] = ["# Pipeline", ""];
        for (const [sec, items] of bySection.entries()) {
          out.push(`## ${sec}`, ...items, "");
        }
        return { content: out.join("\n"), source: "mysql" };
      }
    } catch {
      // fallback to U3 -> local
    }
  }
  const u3Text = await downloadPipelineBackupFromU3(safeUser).catch(() => null);
  if (u3Text && u3Text.trim()) {
    return { content: u3Text, source: "u3" };
  }
  if (fs.existsSync(localPath)) {
    try {
      return { content: fs.readFileSync(localPath, "utf8"), source: "local" };
    } catch {
    }
  }
  return { content: "", source: "none" };
}

export async function backupScanHistoryAndPipelineToU3(
  username: string,
  localHistoryPath: string,
  localPipelinePath: string,
): Promise<{ history: boolean; pipeline: boolean }> {
  const safeUser = normalizeSafeUsername(username);
  let history = false;
  let pipeline = false;
  if (fs.existsSync(localHistoryPath)) {
    history = await uploadScanHistoryBackupToU3(safeUser, fs.readFileSync(localHistoryPath, "utf8")).catch(() => false);
  }
  if (fs.existsSync(localPipelinePath)) {
    pipeline = await uploadPipelineBackupToU3(safeUser, fs.readFileSync(localPipelinePath, "utf8")).catch(() => false);
  }
  return { history, pipeline };
}
