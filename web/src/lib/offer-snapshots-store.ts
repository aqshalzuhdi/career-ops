import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { recordErrorLog } from "@/lib/error-logger";
import {
  downloadOfferSnapshotBackupFromU3,
  isU3Enabled,
  uploadOfferSnapshotBackupToU3,
} from "@/lib/u3-storage";

export type OfferSnapshotRecord = Record<string, unknown> & {
  jobHash: string;
  portalKey?: string;
  company?: string;
  title?: string;
  url?: string;
  description?: string;
  postedAt?: string;
  _custom?: Record<string, unknown>;
  savedAt?: string;
};

function safeUsername(username: string): string {
  return String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase().slice(0, 64);
}

function safeHash(jobHash: string): string {
  return String(jobHash || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
}

function localSnapshotPath(username: string, jobHash: string): string {
  const root = resolveCodeRoot(process.cwd(), process.env);
  return path.join(root, "users", safeUsername(username), ".career-ops-web", "offer-snapshots", `${safeHash(jobHash)}.json`);
}

function writeLocalSnapshotAtomic(username: string, jobHash: string, snapshot: OfferSnapshotRecord): void {
  const file = localSnapshotPath(username, jobHash);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(snapshot), "utf8");
    fs.renameSync(tmp, file);
  } finally {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
    }
  }
}

function readLocalSnapshot(username: string, jobHash: string): OfferSnapshotRecord | null {
  const file = localSnapshotPath(username, jobHash);
  try {
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as OfferSnapshotRecord;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveOfferSnapshot(params: {
  username: string;
  jobHash: string;
  snapshot: OfferSnapshotRecord;
}): Promise<{ source: "mysql" | "u3" | "local"; mysqlOk: boolean; u3Ok: boolean }> {
  const username = safeUsername(params.username);
  const jobHash = safeHash(params.jobHash);
  if (!username || !jobHash) return { source: "local", mysqlOk: false, u3Ok: false };

  const payload: OfferSnapshotRecord = {
    ...params.snapshot,
    jobHash,
    savedAt: params.snapshot.savedAt || new Date().toISOString(),
  };
  const jsonText = JSON.stringify(payload);

  let mysqlOk = false;
  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      if (pool) {
        await pool.query(
          `INSERT INTO co_offer_snapshots (job_hash, username, portal, company, title, url, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             portal = VALUES(portal),
             company = VALUES(company),
             title = VALUES(title),
             url = VALUES(url),
             payload_json = VALUES(payload_json),
             updated_at = CURRENT_TIMESTAMP`,
          [
            jobHash,
            username,
            String(payload.portalKey || "").slice(0, 255),
            String(payload.company || "").slice(0, 255),
            String(payload.title || "").slice(0, 500),
            payload.url ? String(payload.url).slice(0, 2000) : null,
            jsonText,
          ],
        );
        mysqlOk = true;
      }
    } catch (err) {
      void recordErrorLog({
        source: "offer-snapshots-store",
        username,
        error: err,
        context: { operation: "save_mysql", jobHash },
      });
    }
  }

  let u3Ok = false;
  if (isU3Enabled()) {
    u3Ok = await uploadOfferSnapshotBackupToU3(username, jobHash, jsonText);
  }

  try {
    writeLocalSnapshotAtomic(username, jobHash, payload);
  } catch (err) {
    void recordErrorLog({
      source: "offer-snapshots-store",
      username,
      error: err,
      context: { operation: "save_local_backup", jobHash },
    });
  }

  return {
    source: mysqlOk ? "mysql" : u3Ok ? "u3" : "local",
    mysqlOk,
    u3Ok,
  };
}

export async function loadOfferSnapshot(params: {
  username: string;
  jobHash: string;
}): Promise<{ snapshot: OfferSnapshotRecord | null; source: "mysql" | "local" | "u3" | "none" }> {
  const username = safeUsername(params.username);
  const jobHash = safeHash(params.jobHash);
  if (!username || !jobHash) return { snapshot: null, source: "none" };

  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      if (pool) {
        const [rows] = await pool.query(
          `SELECT payload_json FROM co_offer_snapshots WHERE username = ? AND job_hash = ? LIMIT 1`,
          [username, jobHash],
        );
        const list = Array.isArray(rows) ? (rows as Array<{ payload_json?: string }>) : [];
        if (list.length > 0 && list[0]?.payload_json) {
          const parsed = JSON.parse(list[0].payload_json) as OfferSnapshotRecord;
          if (parsed && typeof parsed === "object") {
            return { snapshot: parsed, source: "mysql" };
          }
        }
      }
    } catch (err) {
      void recordErrorLog({
        source: "offer-snapshots-store",
        username,
        error: err,
        context: { operation: "load_mysql", jobHash },
      });
    }
  }

  const localSnap = readLocalSnapshot(username, jobHash);
  if (localSnap) {
    return { snapshot: localSnap, source: "local" };
  }

  if (isU3Enabled()) {
    const raw = await downloadOfferSnapshotBackupFromU3(username, jobHash);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as OfferSnapshotRecord;
        if (parsed && typeof parsed === "object") {
          try {
            writeLocalSnapshotAtomic(username, jobHash, parsed);
          } catch {
          }
          return { snapshot: parsed, source: "u3" };
        }
      } catch {
      }
    }
  }

  return { snapshot: null, source: "none" };
}
