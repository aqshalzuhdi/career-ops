import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { RowDataPacket } from "mysql2/promise";
import { recordErrorLog } from "@/lib/error-logger";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import {
  downloadFallbackTokensBackupFromU3,
  uploadFallbackTokensBackupToU3,
} from "@/lib/u3-storage";

export type FallbackTokenKind = "dynamic" | "static";
export type FallbackTokenCategory = "extraction_default" | "webhook" | "general";

export type FallbackTokenRecord = {
  id: string;
  token: string;
  exampleOutput: string;
  description: string;
  category: FallbackTokenCategory;
  kind: FallbackTokenKind;
  selectable: boolean;
  isSystem: boolean;
  sortOrder: number;
  active: boolean;
  updatedAt: string;
};

export type FallbackTokenSource = "mysql" | "u3" | "local" | "seed";

export class FallbackTokenValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FallbackTokenValidationError";
  }
}

export const DEFAULT_FALLBACK_TOKENS: FallbackTokenRecord[] = [
  {
    id: "seed_now_dmy_slash",
    token: "{{now:DD/MM/YYYY}}",
    exampleOutput: "27/12/2026",
    description: "Tanggal hari ini format DD/MM/YYYY",
    category: "extraction_default",
    kind: "dynamic",
    selectable: true,
    isSystem: true,
    sortOrder: 10,
    active: true,
    updatedAt: "2026-12-27T00:00:00.000Z",
  },
  {
    id: "seed_now_iso_date",
    token: "{{now:YYYY-MM-DD}}",
    exampleOutput: "2026-12-27",
    description: "Tanggal hari ini format YYYY-MM-DD",
    category: "extraction_default",
    kind: "dynamic",
    selectable: true,
    isSystem: true,
    sortOrder: 20,
    active: true,
    updatedAt: "2026-12-27T00:00:00.000Z",
  },
  {
    id: "seed_now_dmy_dot",
    token: "{{now:D. M. YYYY.}}",
    exampleOutput: "27. 12. 2026.",
    description: "Tanggal hari ini format titik (mis. halaman bs_ID)",
    category: "extraction_default",
    kind: "dynamic",
    selectable: true,
    isSystem: true,
    sortOrder: 30,
    active: true,
    updatedAt: "2026-12-27T00:00:00.000Z",
  },
  {
    id: "seed_now_short_month_time",
    token: "{{now:DD MMM YYYY HH:mm}}",
    exampleOutput: "27 Dec 2026 02:08",
    description: "Tanggal + jam 24h dengan bulan singkat",
    category: "extraction_default",
    kind: "dynamic",
    selectable: true,
    isSystem: true,
    sortOrder: 40,
    active: true,
    updatedAt: "2026-12-27T00:00:00.000Z",
  },
  {
    id: "seed_now_long_month",
    token: "{{now:DD MMMM YYYY}}",
    exampleOutput: "27 December 2026",
    description: "Tanggal hari ini dengan nama bulan lengkap",
    category: "extraction_default",
    kind: "dynamic",
    selectable: true,
    isSystem: true,
    sortOrder: 50,
    active: true,
    updatedAt: "2026-12-27T00:00:00.000Z",
  },
  {
    id: "seed_today",
    token: "{{today}}",
    exampleOutput: "27/12/2026",
    description: "Shorthand DD/MM/YYYY",
    category: "extraction_default",
    kind: "dynamic",
    selectable: true,
    isSystem: true,
    sortOrder: 60,
    active: true,
    updatedAt: "2026-12-27T00:00:00.000Z",
  },
  {
    id: "seed_now_iso",
    token: "{{now}}",
    exampleOutput: "2026-12-27T02:08:01.704Z",
    description: "ISO timestamp lengkap",
    category: "extraction_default",
    kind: "dynamic",
    selectable: true,
    isSystem: true,
    sortOrder: 70,
    active: true,
    updatedAt: "2026-12-27T00:00:00.000Z",
  },
  {
    id: "seed_static_example",
    token: "Indonesia",
    exampleOutput: "Indonesia",
    description: "Teks statis biasa (didukung teks biasa)",
    category: "extraction_default",
    kind: "static",
    selectable: false,
    isSystem: true,
    sortOrder: 80,
    active: true,
    updatedAt: "2026-12-27T00:00:00.000Z",
  },
];

let tableReady = false;

function getLocalFilePath(): string {
  const dataRoot = process.env.CAREER_OPS_DATA_DIR || path.resolve(process.cwd(), "..", "data");
  return path.join(dataRoot, "extraction-fallback-tokens.json");
}

function readLocalFile(): FallbackTokenRecord[] | null {
  try {
    const file = getLocalFilePath();
    if (!fs.existsSync(file)) return null;
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw) as { items?: FallbackTokenRecord[] };
    if (!Array.isArray(parsed?.items)) return null;
    return sortItems(parsed.items);
  } catch (err) {
    void recordErrorLog({
      source: "fallback-tokens-store",
      username: "system",
      error: err,
      context: { operation: "read_local" },
    });
    return null;
  }
}

function writeLocalFile(items: FallbackTokenRecord[]): void {
  try {
    const file = getLocalFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ items: sortItems(items), updatedAt: new Date().toISOString() }, null, 2), "utf8");
  } catch (err) {
    void recordErrorLog({
      source: "fallback-tokens-store",
      username: "system",
      error: err,
      context: { operation: "write_local" },
    });
  }
}

function sortItems(items: FallbackTokenRecord[]): FallbackTokenRecord[] {
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder || a.token.localeCompare(b.token));
}

async function ensureTable(): Promise<void> {
  if (tableReady || !isMysqlEnabled()) return;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS co_extraction_fallback_tokens (
      id VARCHAR(64) PRIMARY KEY,
      token VARCHAR(255) NOT NULL,
      example_output VARCHAR(255) NOT NULL DEFAULT '',
      description VARCHAR(500) NOT NULL DEFAULT '',
      category VARCHAR(64) NOT NULL DEFAULT 'extraction_default',
      kind VARCHAR(16) NOT NULL DEFAULT 'dynamic',
      selectable TINYINT(1) NOT NULL DEFAULT 1,
      is_system TINYINT(1) NOT NULL DEFAULT 0,
      sort_order INT NOT NULL DEFAULT 100,
      active TINYINT(1) NOT NULL DEFAULT 1,
      updated_at VARCHAR(64) NOT NULL,
      UNIQUE KEY uk_fallback_token (token)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  tableReady = true;
}

function rowToRecord(row: RowDataPacket): FallbackTokenRecord {
  const kind: FallbackTokenKind = row.kind === "static" ? "static" : "dynamic";
  const catRaw = String(row.category || "extraction_default");
  const category: FallbackTokenCategory =
    catRaw === "webhook" || catRaw === "general" ? catRaw : "extraction_default";
  return {
    id: String(row.id),
    token: String(row.token),
    exampleOutput: String(row.example_output ?? ""),
    description: String(row.description ?? ""),
    category,
    kind,
    selectable: kind === "dynamic" && Boolean(row.selectable),
    isSystem: Boolean(row.is_system),
    sortOrder: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 100,
    active: Boolean(row.active),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

async function mirrorSnapshot(items: FallbackTokenRecord[]): Promise<void> {
  const sorted = sortItems(items);
  writeLocalFile(sorted);
  await uploadFallbackTokensBackupToU3(
    JSON.stringify({ items: sorted, updatedAt: new Date().toISOString() }, null, 2),
  );
}

export function validateFallbackTokenInput(input: Record<string, unknown>, isCreate = true): Partial<FallbackTokenRecord> {
  const token = typeof input.token === "string" ? input.token.trim() : undefined;
  const exampleOutput = typeof input.exampleOutput === "string" ? input.exampleOutput.trim() : undefined;
  const description = typeof input.description === "string" ? input.description.trim() : undefined;
  const kindRaw = typeof input.kind === "string" ? input.kind.trim().toLowerCase() : undefined;
  const kind: FallbackTokenKind | undefined =
    kindRaw === "static" ? "static" : kindRaw === "dynamic" ? "dynamic" : undefined;
  const catRaw = typeof input.category === "string" ? input.category.trim().toLowerCase() : undefined;
  const category: FallbackTokenCategory | undefined =
    catRaw === "extraction_default" || catRaw === "webhook" || catRaw === "general"
      ? catRaw
      : isCreate
        ? "extraction_default"
        : undefined;

  if (isCreate && (!token || token.length < 1 || token.length > 255)) {
    throw new FallbackTokenValidationError("Token wajib diisi (1-255 karakter).");
  }
  if (token !== undefined && (token.length < 1 || token.length > 255)) {
    throw new FallbackTokenValidationError("Token harus 1-255 karakter.");
  }
  if (exampleOutput !== undefined && exampleOutput.length > 255) {
    throw new FallbackTokenValidationError("Hasil contoh maksimal 255 karakter.");
  }
  if (description !== undefined && description.length > 500) {
    throw new FallbackTokenValidationError("Deskripsi maksimal 500 karakter.");
  }

  const effectiveKind = kind ?? (isCreate ? "dynamic" : undefined);
  const selectable =
    effectiveKind === "static"
      ? false
      : typeof input.selectable === "boolean"
        ? input.selectable
        : isCreate
          ? true
          : undefined;
  const sortOrder =
    input.sortOrder !== undefined && Number.isFinite(Number(input.sortOrder))
      ? Math.max(0, Math.min(99999, Math.floor(Number(input.sortOrder))))
      : isCreate
        ? 100
        : undefined;
  const active = typeof input.active === "boolean" ? input.active : isCreate ? true : undefined;

  return { token, exampleOutput, description, category, kind: effectiveKind, selectable, sortOrder, active };
}

export async function listFallbackTokens(opts?: {
  activeOnly?: boolean;
  category?: string;
}): Promise<{
  items: FallbackTokenRecord[];
  source: FallbackTokenSource;
}> {
  const activeOnly = opts?.activeOnly === true;
  const categoryFilter = typeof opts?.category === "string" ? opts.category.trim().toLowerCase() : "";
  const filterItems = (list: FallbackTokenRecord[]) =>
    sortItems(list).filter((x) => {
      if (activeOnly && !x.active) return false;
      if (categoryFilter && categoryFilter !== "all") {
        const cat = x.category || "extraction_default";
        return cat === categoryFilter || cat === "general";
      }
      return true;
    });

  // 1. Primary SOT: MySQL
  if (isMysqlEnabled()) {
    try {
      await ensureTable();
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT id, token, example_output, description, category, kind, selectable, is_system, sort_order, active, updated_at FROM co_extraction_fallback_tokens ORDER BY sort_order ASC, token ASC",
      );
      if (rows.length > 0) {
        return { items: filterItems(rows.map(rowToRecord)), source: "mysql" };
      }
      // Seed MySQL from U3 -> local -> default on first run
      let seedItems: FallbackTokenRecord[] | null = null;
      const u3Raw = await downloadFallbackTokensBackupFromU3();
      if (u3Raw) {
        try {
          const parsed = JSON.parse(u3Raw) as { items?: FallbackTokenRecord[] };
          if (Array.isArray(parsed?.items) && parsed.items.length > 0) seedItems = parsed.items;
        } catch {
          seedItems = null;
        }
      }
      if (!seedItems) {
        const local = readLocalFile();
        if (local && local.length > 0) seedItems = local;
      }
      const initial = seedItems ?? DEFAULT_FALLBACK_TOKENS;
      for (const item of initial) {
        await pool.execute(
          `INSERT IGNORE INTO co_extraction_fallback_tokens
           (id, token, example_output, description, category, kind, selectable, is_system, sort_order, active, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            item.token,
            item.exampleOutput,
            item.description,
            item.category || "extraction_default",
            item.kind,
            item.kind === "dynamic" && item.selectable ? 1 : 0,
            item.isSystem ? 1 : 0,
            item.sortOrder,
            item.active ? 1 : 0,
            item.updatedAt || new Date().toISOString(),
          ],
        );
      }
      await mirrorSnapshot(initial);
      return { items: filterItems(initial), source: "mysql" };
    } catch (err) {
      void recordErrorLog({
        source: "fallback-tokens-store",
        username: "system",
        error: err,
        context: { operation: "list_mysql" },
      });
    }
  }

  // 2. Fallback 1: U3
  const u3Raw = await downloadFallbackTokensBackupFromU3();
  if (u3Raw) {
    try {
      const parsed = JSON.parse(u3Raw) as { items?: FallbackTokenRecord[] };
      if (Array.isArray(parsed?.items) && parsed.items.length > 0) {
        return { items: filterItems(parsed.items), source: "u3" };
      }
    } catch (err) {
      void recordErrorLog({
        source: "fallback-tokens-store",
        username: "system",
        error: err,
        context: { operation: "parse_u3" },
      });
    }
  }

  // 3. Fallback 2: Local JSON file
  const local = readLocalFile();
  if (local && local.length > 0) {
    return { items: filterItems(local), source: "local" };
  }

  // 4. Built-in seed
  return { items: filterItems(DEFAULT_FALLBACK_TOKENS), source: "seed" };
}

export async function createFallbackToken(rawInput: Record<string, unknown>): Promise<FallbackTokenRecord> {
  const valid = validateFallbackTokenInput(rawInput, true);
  const current = await listFallbackTokens();
  if (current.items.some((x) => x.token === valid.token)) {
    throw new FallbackTokenValidationError(`Token "${valid.token}" sudah terdaftar.`);
  }
  const now = new Date().toISOString();
  const kind: FallbackTokenKind = valid.kind === "static" ? "static" : "dynamic";
  const record: FallbackTokenRecord = {
    id: `ft_${crypto.randomBytes(6).toString("hex")}`,
    token: valid.token!,
    exampleOutput: valid.exampleOutput ?? "",
    description: valid.description ?? "",
    category: valid.category ?? "extraction_default",
    kind,
    selectable: kind === "dynamic" && valid.selectable !== false,
    isSystem: false,
    sortOrder: valid.sortOrder ?? 100,
    active: valid.active !== false,
    updatedAt: now,
  };

  if (isMysqlEnabled()) {
    try {
      await ensureTable();
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO co_extraction_fallback_tokens
         (id, token, example_output, description, category, kind, selectable, is_system, sort_order, active, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          record.id,
          record.token,
          record.exampleOutput,
          record.description,
          record.category,
          record.kind,
          record.selectable ? 1 : 0,
          record.isSystem ? 1 : 0,
          record.sortOrder,
          record.active ? 1 : 0,
          record.updatedAt,
        ],
      );
    } catch (err) {
      void recordErrorLog({
        source: "fallback-tokens-store",
        username: "system",
        error: err,
        context: { operation: "create_mysql" },
      });
    }
  }

  await mirrorSnapshot([...current.items, record]);
  return record;
}

export async function updateFallbackToken(id: string, rawInput: Record<string, unknown>): Promise<FallbackTokenRecord> {
  const cleanId = String(id || "").trim();
  if (!cleanId) throw new FallbackTokenValidationError("ID token wajib diisi.");
  const valid = validateFallbackTokenInput(rawInput, false);
  const current = await listFallbackTokens();
  const idx = current.items.findIndex((x) => x.id === cleanId);
  if (idx === -1) throw new FallbackTokenValidationError("Fallback token tidak ditemukan.");
  const existing = current.items[idx];
  const nextKind: FallbackTokenKind = valid.kind ?? existing.kind;
  const nextToken = valid.token ?? existing.token;
  if (nextToken !== existing.token && current.items.some((x) => x.token === nextToken && x.id !== cleanId)) {
    throw new FallbackTokenValidationError(`Token "${nextToken}" sudah digunakan.`);
  }
  const updated: FallbackTokenRecord = {
    ...existing,
    token: nextToken,
    exampleOutput: valid.exampleOutput ?? existing.exampleOutput,
    description: valid.description ?? existing.description,
    category: valid.category ?? existing.category,
    kind: nextKind,
    selectable: nextKind === "static" ? false : (valid.selectable ?? existing.selectable),
    isSystem: existing.isSystem,
    sortOrder: valid.sortOrder ?? existing.sortOrder,
    active: valid.active ?? existing.active,
    updatedAt: new Date().toISOString(),
  };

  if (isMysqlEnabled()) {
    try {
      await ensureTable();
      const pool = getMysqlPool();
      await pool.execute(
        `UPDATE co_extraction_fallback_tokens
         SET token = ?, example_output = ?, description = ?, category = ?, kind = ?, selectable = ?, sort_order = ?, active = ?, updated_at = ?
         WHERE id = ?`,
        [
          updated.token,
          updated.exampleOutput,
          updated.description,
          updated.category,
          updated.kind,
          updated.selectable ? 1 : 0,
          updated.sortOrder,
          updated.active ? 1 : 0,
          updated.updatedAt,
          updated.id,
        ],
      );
    } catch (err) {
      void recordErrorLog({
        source: "fallback-tokens-store",
        username: "system",
        error: err,
        context: { operation: "update_mysql" },
      });
    }
  }

  const nextAll = [...current.items];
  nextAll[idx] = updated;
  await mirrorSnapshot(nextAll);
  return updated;
}

export async function deleteFallbackToken(id: string): Promise<void> {
  const cleanId = String(id || "").trim();
  if (!cleanId) throw new FallbackTokenValidationError("ID token wajib diisi.");
  const current = await listFallbackTokens();
  const target = current.items.find((x) => x.id === cleanId);
  if (!target) {
    throw new FallbackTokenValidationError("Fallback token tidak ditemukan.");
  }
  if (target.isSystem) {
    throw new FallbackTokenValidationError("Item bawaan sistem tidak bisa dihapus — nonaktifkan lewat status Aktif.");
  }
  const nextAll = current.items.filter((x) => x.id !== cleanId);

  if (isMysqlEnabled()) {
    try {
      await ensureTable();
      const pool = getMysqlPool();
      await pool.execute("DELETE FROM co_extraction_fallback_tokens WHERE id = ?", [cleanId]);
    } catch (err) {
      void recordErrorLog({
        source: "fallback-tokens-store",
        username: "system",
        error: err,
        context: { operation: "delete_mysql" },
      });
    }
  }

  await mirrorSnapshot(nextAll);
}
