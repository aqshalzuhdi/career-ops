import crypto from "node:crypto";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import {
  DEFAULT_PROMPT_GUIDE_ITEMS,
  type PromptGuideItem,
  type PromptGuideItemType,
  type PromptGuidePresetMeta,
} from "@/lib/prompt-guide-defaults";

export {
  DEFAULT_PROMPT_GUIDE_ITEMS,
  type PromptGuideItem,
  type PromptGuideItemType,
  type PromptGuidePresetMeta,
};

export type PromptGuideInput = {
  id?: string;
  tabKey: string;
  tabLabel: string;
  itemType: PromptGuideItemType;
  title: string;
  contentMd?: string | null;
  meta?: PromptGuidePresetMeta | null;
  sortOrder?: number;
  isPublished?: boolean;
};

const CACHE_TTL_MS = 20_000;
let cachedItems: { data: PromptGuideItem[]; ts: number } | null = null;
let seedAttempted = false;

function parseMetaJson(raw: unknown): PromptGuidePresetMeta | null {
  if (!raw) return null;
  try {
    const obj = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
    const rec = obj as Record<string, unknown>;
    return {
      name: String(rec.name || ""),
      temp: String(rec.temp || ""),
      humanize: String(rec.humanize || ""),
      desc: String(rec.desc || ""),
      bestFor: String(rec.bestFor || ""),
    };
  } catch {
    return null;
  }
}

function mapRow(row: Record<string, unknown>): PromptGuideItem {
  const itemType: PromptGuideItemType = row.item_type === "table_row" ? "table_row" : "card";
  return {
    id: String(row.id || ""),
    tabKey: String(row.tab_key || "tutorial"),
    tabLabel: String(row.tab_label || String(row.tab_key || "Panduan")),
    itemType,
    title: String(row.title || ""),
    contentMd: row.content_md ? String(row.content_md) : "",
    meta: itemType === "table_row" ? parseMetaJson(row.meta_json) : null,
    sortOrder: Number(row.sort_order ?? 0),
    isPublished: Boolean(Number(row.is_published ?? 1)),
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    updatedAt: Number(row.updated_at ?? 0),
  };
}

export function invalidatePromptGuideCache() {
  cachedItems = null;
}

async function seedDefaultsIfEmpty() {
  const pool = getMysqlPool();
  const [countRows] = await pool.query("SELECT COUNT(*) AS cnt FROM co_prompt_guide_items");
  const cnt = Array.isArray(countRows) && countRows[0] ? Number((countRows[0] as Record<string, unknown>).cnt || 0) : 0;
  if (cnt > 0) return;

  const now = Date.now();
  for (const item of DEFAULT_PROMPT_GUIDE_ITEMS) {
    await pool.query(
      `INSERT IGNORE INTO co_prompt_guide_items
        (id, tab_key, tab_label, item_type, title, content_md, meta_json, sort_order, is_published, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        item.tabKey,
        item.tabLabel,
        item.itemType,
        item.title,
        item.contentMd || null,
        item.meta ? JSON.stringify(item.meta) : null,
        item.sortOrder,
        item.isPublished ? 1 : 0,
        "system",
        now,
      ],
    );
  }
}

export async function loadPromptGuideItems(options?: {
  includeUnpublished?: boolean;
  forceRefresh?: boolean;
}): Promise<{ items: PromptGuideItem[]; source: "mysql" | "fallback" }> {
  const includeUnpublished = Boolean(options?.includeUnpublished);
  const forceRefresh = Boolean(options?.forceRefresh);

  if (!isMysqlEnabled()) {
    const items = includeUnpublished
      ? DEFAULT_PROMPT_GUIDE_ITEMS
      : DEFAULT_PROMPT_GUIDE_ITEMS.filter((x) => x.isPublished);
    return { items, source: "fallback" };
  }

  if (!forceRefresh && cachedItems && Date.now() - cachedItems.ts < CACHE_TTL_MS) {
    const items = includeUnpublished
      ? cachedItems.data
      : cachedItems.data.filter((x) => x.isPublished);
    return { items, source: "mysql" };
  }

  try {
    await ensureMysqlSchema();
    if (!seedAttempted) {
      seedAttempted = true;
      await seedDefaultsIfEmpty();
    }
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      `SELECT id, tab_key, tab_label, item_type, title, content_md, meta_json, sort_order, is_published, updated_by, updated_at
       FROM co_prompt_guide_items
       ORDER BY sort_order ASC, id ASC`,
    );
    const list = Array.isArray(rows) ? (rows as Record<string, unknown>[]).map(mapRow) : [];
    if (list.length === 0) {
      await seedDefaultsIfEmpty();
      const [seededRows] = await pool.query(
        `SELECT id, tab_key, tab_label, item_type, title, content_md, meta_json, sort_order, is_published, updated_by, updated_at
         FROM co_prompt_guide_items
         ORDER BY sort_order ASC, id ASC`,
      );
      const seededList = Array.isArray(seededRows) ? (seededRows as Record<string, unknown>[]).map(mapRow) : [];
      cachedItems = { data: seededList, ts: Date.now() };
      const items = includeUnpublished ? seededList : seededList.filter((x) => x.isPublished);
      return { items, source: "mysql" };
    }
    cachedItems = { data: list, ts: Date.now() };
    const items = includeUnpublished ? list : list.filter((x) => x.isPublished);
    return { items, source: "mysql" };
  } catch {
    const items = includeUnpublished
      ? DEFAULT_PROMPT_GUIDE_ITEMS
      : DEFAULT_PROMPT_GUIDE_ITEMS.filter((x) => x.isPublished);
    return { items, source: "fallback" };
  }
}

export async function savePromptGuideItem(input: PromptGuideInput, updatedBy: string): Promise<PromptGuideItem> {
  if (!isMysqlEnabled()) {
    throw new Error("MySQL tidak aktif; perubahan Dynamic Prompt Guide membutuhkan MySQL.");
  }
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const now = Date.now();
  const id = (input.id || "").trim() || `guide-${crypto.randomBytes(6).toString("hex")}`;
  const tabKey = input.tabKey.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-") || "tutorial";
  const tabLabel = input.tabLabel.trim() || tabKey;
  const itemType: PromptGuideItemType = input.itemType === "table_row" ? "table_row" : "card";
  const title = input.title.trim() || (itemType === "table_row" ? input.meta?.name || "Preset" : "Panduan");
  const contentMd = itemType === "card" ? String(input.contentMd || "").trim() : "";
  const meta: PromptGuidePresetMeta | null =
    itemType === "table_row"
      ? {
          name: String(input.meta?.name || title).trim(),
          temp: String(input.meta?.temp || "").trim(),
          humanize: String(input.meta?.humanize || "").trim(),
          desc: String(input.meta?.desc || "").trim(),
          bestFor: String(input.meta?.bestFor || "").trim(),
        }
      : null;
  const sortOrder = Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : 0;
  const isPublished = input.isPublished !== false;

  await pool.query(
    `INSERT INTO co_prompt_guide_items
      (id, tab_key, tab_label, item_type, title, content_md, meta_json, sort_order, is_published, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       tab_key = VALUES(tab_key),
       tab_label = VALUES(tab_label),
       item_type = VALUES(item_type),
       title = VALUES(title),
       content_md = VALUES(content_md),
       meta_json = VALUES(meta_json),
       sort_order = VALUES(sort_order),
       is_published = VALUES(is_published),
       updated_by = VALUES(updated_by),
       updated_at = VALUES(updated_at)`,
    [
      id,
      tabKey,
      tabLabel,
      itemType,
      title,
      contentMd || null,
      meta ? JSON.stringify(meta) : null,
      sortOrder,
      isPublished ? 1 : 0,
      updatedBy,
      now,
    ],
  );
  invalidatePromptGuideCache();
  return {
    id,
    tabKey,
    tabLabel,
    itemType,
    title,
    contentMd,
    meta,
    sortOrder,
    isPublished,
    updatedBy,
    updatedAt: now,
  };
}

export async function deletePromptGuideItem(id: string): Promise<boolean> {
  if (!isMysqlEnabled()) {
    throw new Error("MySQL tidak aktif; penghapusan Dynamic Prompt Guide membutuhkan MySQL.");
  }
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [res] = await pool.query("DELETE FROM co_prompt_guide_items WHERE id = ?", [id]);
  invalidatePromptGuideCache();
  const affected = Number((res as { affectedRows?: number })?.affectedRows || 0);
  return affected > 0;
}
