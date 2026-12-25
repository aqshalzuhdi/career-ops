import fs from "node:fs";
import path from "node:path";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";

const TEXT_EXTS = new Set([".md", ".txt", ".json", ".yml", ".yaml", ".tsv", ".csv", ".html"]);
const SKIP_FILES = new Set([".env", "ai-providers.json", "ai-models.json", "cv.md", "scan-history.tsv", "pipeline.md"]);
const SKIP_DIRS = ["documents/", "output/", "reports/", "jds/", "writing-samples/", "data/templates/", "templates/"];
const MAX_TEXT_BYTES = 512 * 1024;
const SYNC_TTL_MS = 10_000;

const globalForSync = globalThis as typeof globalThis & {
  __coTextSyncLast?: Map<string, number>;
  __coTextSyncInflight?: Map<string, Promise<void>>;
};

export function isSyncableTextRelPath(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!norm || norm.includes("..")) return false;
  const lower = norm.toLowerCase();
  if (SKIP_DIRS.some((d) => lower.startsWith(d))) return false;
  const base = path.posix.basename(lower);
  if (SKIP_FILES.has(base) || base.startsWith("resume") || base.startsWith("cv-") || base.startsWith("cv_")) return false;
  const ext = path.posix.extname(base);
  return TEXT_EXTS.has(ext);
}

function getUserRootDir(username: string): string {
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safe) throw new Error("Invalid username");
  return path.join(resolveCodeRoot(process.cwd(), process.env), "users", safe);
}

function walkTextFiles(dir: string, baseDir: string, out: Map<string, { abs: string; mtimeMs: number }>): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".env" && entry.name !== ".career-ops-web") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTextFiles(full, baseDir, out);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, "/");
      if (!isSyncableTextRelPath(rel)) continue;
      try {
        const st = fs.statSync(full);
        if (st.size <= MAX_TEXT_BYTES) {
          out.set(rel, { abs: full, mtimeMs: Math.floor(st.mtimeMs) });
        }
      } catch {
      }
    }
  }
}

export async function pushUserTextFileToMysql(username: string, relPath: string): Promise<void> {
  if (!isMysqlEnabled()) return;
  const target = username.trim().toLowerCase();
  const rel = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!target || !isSyncableTextRelPath(rel)) return;
  const abs = path.join(getUserRootDir(target), rel);
  if (!fs.existsSync(abs)) return;
  const st = fs.statSync(abs);
  if (!st.isFile() || st.size > MAX_TEXT_BYTES) return;
  const content = fs.readFileSync(abs, "utf8");
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.execute(
    `INSERT INTO co_user_text_files (username, rel_path, content, updated_at_ms)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE content = VALUES(content), updated_at_ms = VALUES(updated_at_ms)`,
    [target, rel, content, Math.floor(st.mtimeMs)],
  );
}

export async function syncUserTextFilesWithMysql(username: string, opts?: { force?: boolean }): Promise<void> {
  if (!isMysqlEnabled()) return;
  const target = username.trim().toLowerCase();
  if (!target) return;

  if (!globalForSync.__coTextSyncLast) globalForSync.__coTextSyncLast = new Map();
  if (!globalForSync.__coTextSyncInflight) globalForSync.__coTextSyncInflight = new Map();

  const last = globalForSync.__coTextSyncLast.get(target) || 0;
  if (!opts?.force && Date.now() - last < SYNC_TTL_MS) return;

  const existing = globalForSync.__coTextSyncInflight.get(target);
  if (existing) return existing;

  const task = (async () => {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      const userRoot = getUserRootDir(target);
      const localFiles = new Map<string, { abs: string; mtimeMs: number }>();
      walkTextFiles(userRoot, userRoot, localFiles);

      const [rows] = await pool.query(
        "SELECT rel_path, updated_at_ms FROM co_user_text_files WHERE username = ?",
        [target],
      );
      const dbMap = new Map<string, number>();
      if (Array.isArray(rows)) {
        for (const r of rows as Array<Record<string, unknown>>) {
          const rel = String(r.rel_path || "");
          if (rel) dbMap.set(rel, Number(r.updated_at_ms) || 0);
        }
      }

      const toPull: string[] = [];
      for (const [rel, dbMs] of dbMap.entries()) {
        const loc = localFiles.get(rel);
        if (!loc || dbMs > loc.mtimeMs + 1500) {
          toPull.push(rel);
        }
      }

      if (toPull.length > 0) {
        const placeholders = toPull.map(() => "?").join(",");
        const [contentRows] = await pool.query(
          `SELECT rel_path, content, updated_at_ms FROM co_user_text_files WHERE username = ? AND rel_path IN (${placeholders})`,
          [target, ...toPull],
        );
        if (Array.isArray(contentRows)) {
          for (const r of contentRows as Array<Record<string, unknown>>) {
            const rel = String(r.rel_path || "");
            if (!isSyncableTextRelPath(rel)) continue;
            const abs = path.join(userRoot, rel);
            fs.mkdirSync(path.dirname(abs), { recursive: true });
            fs.writeFileSync(abs, String(r.content ?? ""), "utf8");
            const ms = Number(r.updated_at_ms) || Date.now();
            const sec = ms / 1000;
            try {
              fs.utimesSync(abs, sec, sec);
            } catch {
            }
          }
        }
      }

      for (const [rel, loc] of localFiles.entries()) {
        const dbMs = dbMap.get(rel);
        if (dbMs === undefined || loc.mtimeMs > dbMs + 1500) {
          const content = fs.readFileSync(loc.abs, "utf8");
          await pool.execute(
            `INSERT INTO co_user_text_files (username, rel_path, content, updated_at_ms)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE content = VALUES(content), updated_at_ms = VALUES(updated_at_ms)`,
            [target, rel, content, loc.mtimeMs],
          );
        }
      }

      globalForSync.__coTextSyncLast?.set(target, Date.now());
    } catch {
    } finally {
      globalForSync.__coTextSyncInflight?.delete(target);
    }
  })();

  globalForSync.__coTextSyncInflight.set(target, task);
  await task;
}
