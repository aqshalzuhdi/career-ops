import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { recordErrorLog } from "@/lib/error-logger";
import {
  downloadWebhookTypesBackupFromU3,
  isU3Enabled,
  uploadWebhookTypesBackupToU3,
} from "@/lib/u3-storage";

export type WebhookTypeGroup = "section" | "item";

export type WebhookTypeRecord = {
  id: string;
  username: string;
  group: WebhookTypeGroup;
  code: string;
  label: string;
  description: string;
  isActive: boolean;
  isSystem: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
};

type LocalSnapshot = {
  updatedAt: string;
  pendingMysqlSync: boolean;
  pendingU3Sync: boolean;
  items: WebhookTypeRecord[];
};

export class WebhookTypeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookTypeValidationError";
  }
}

const DEFAULT_SEED_TYPES: Array<{
  group: WebhookTypeGroup;
  code: string;
  label: string;
  description: string;
  displayOrder: number;
}> = [
  // Section Types
  { group: "section", code: "TEXT", label: "Standard Card (Default)", description: "Standard content card with heading and items.", displayOrder: 1 },
  { group: "section", code: "HEADING", label: "Featured Card (Bold Title)", description: "Prominent section card with bold header emphasis.", displayOrder: 2 },
  { group: "section", code: "CALLOUT", label: "Callout Card (Highlighted Box)", description: "Highlighted box for instructions or key notes.", displayOrder: 3 },
  { group: "section", code: "H_SCROLL", label: "Horizontal Scroll (Swipeable Row)", description: "Swipeable horizontal row suited for badges or tags.", displayOrder: 4 },
  // Item Types
  { group: "item", code: "PARAGRAPH", label: "Paragraph", description: "Plain paragraph block.", displayOrder: 1 },
  { group: "item", code: "UNORDERED_LIST", label: "Bullet List", description: "Unordered bullet list item.", displayOrder: 2 },
  { group: "item", code: "ORDERED_LIST", label: "Numbered List", description: "Ordered numbered list item.", displayOrder: 3 },
  { group: "item", code: "CHECKLIST", label: "Checklist", description: "Checklist item with check indicator.", displayOrder: 4 },
  { group: "item", code: "BADGE", label: "Badge", description: "Compact tag/badge pill.", displayOrder: 5 },
  { group: "item", code: "BADGE_CHECK", label: "Badge Check", description: "Tag/badge pill with check mark.", displayOrder: 6 },
  { group: "item", code: "QUOTE", label: "Quote", description: "Styled quote block.", displayOrder: 7 },
  { group: "item", code: "CALLOUT", label: "Callout", description: "Highlighted inline callout item.", displayOrder: 8 },
];

const CODE_RE = /^[A-Z0-9_]{2,64}$/;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;

function safeUsername(username: string): string {
  return String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
}

function localFilePath(username: string): string {
  const root = resolveCodeRoot(process.cwd(), process.env);
  return path.join(root, "users", safeUsername(username), ".career-ops-web", "webhook-types.json");
}

function readLocalSnapshot(username: string): LocalSnapshot {
  const file = localFilePath(username);
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<LocalSnapshot>;
    return {
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date(0).toISOString(),
      pendingMysqlSync: raw.pendingMysqlSync === true,
      pendingU3Sync: raw.pendingU3Sync === true,
      items: Array.isArray(raw.items) ? raw.items : [],
    };
  } catch {
    return {
      updatedAt: new Date(0).toISOString(),
      pendingMysqlSync: false,
      pendingU3Sync: false,
      items: [],
    };
  }
}

function writeLocalSnapshotAtomic(
  username: string,
  items: WebhookTypeRecord[],
  flags: { pendingMysqlSync?: boolean; pendingU3Sync?: boolean } = {},
): void {
  const file = localFilePath(username);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
  const snapshot: LocalSnapshot = {
    updatedAt: new Date().toISOString(),
    pendingMysqlSync: flags.pendingMysqlSync === true,
    pendingU3Sync: flags.pendingU3Sync === true,
    items,
  };
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
    fs.renameSync(tmp, file);
  } finally {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

async function mirrorSnapshotToU3(safe: string, items: WebhookTypeRecord[], pendingMysqlSync: boolean): Promise<void> {
  if (!isU3Enabled()) {
    writeLocalSnapshotAtomic(safe, items, { pendingMysqlSync, pendingU3Sync: false });
    return;
  }
  const payload = JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 2);
  const uploaded = await uploadWebhookTypesBackupToU3(safe, payload);
  writeLocalSnapshotAtomic(safe, items, { pendingMysqlSync, pendingU3Sync: !uploaded });
}

function makeSeedRecords(username: string): WebhookTypeRecord[] {
  const now = new Date().toISOString();
  const safe = safeUsername(username);
  return DEFAULT_SEED_TYPES.map((t) => ({
    id: `wht_${t.group}_${t.code.toLowerCase()}_${safe.slice(0, 8)}`,
    username: safe,
    group: t.group,
    code: t.code,
    label: t.label,
    description: t.description,
    isActive: true,
    isSystem: true,
    displayOrder: t.displayOrder,
    createdAt: now,
    updatedAt: now,
  }));
}

function normalizeGroup(raw: unknown): WebhookTypeGroup {
  const val = String(raw ?? "").trim().toLowerCase();
  if (val === "section" || val === "item") return val;
  throw new WebhookTypeValidationError("Group must be 'section' or 'item'.");
}

function normalizeCode(raw: unknown): string {
  const code = String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!CODE_RE.test(code)) {
    throw new WebhookTypeValidationError("Code must be 2-64 characters using A-Z, 0-9, or underscore.");
  }
  return code;
}

function mapRow(row: Record<string, unknown>): WebhookTypeRecord {
  return {
    id: String(row.id || ""),
    username: String(row.username || ""),
    group: String(row.type_group) === "item" ? "item" : "section",
    code: String(row.code || ""),
    label: String(row.label || ""),
    description: String(row.description || ""),
    isActive: Number(row.is_active) !== 0,
    isSystem: Number(row.is_system) === 1,
    displayOrder: Number(row.display_order || 0),
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : new Date().toISOString(),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : new Date().toISOString(),
  };
}

function sortItems(items: WebhookTypeRecord[]): WebhookTypeRecord[] {
  return [...items].sort(
    (a, b) => a.group.localeCompare(b.group) || a.displayOrder - b.displayOrder || a.code.localeCompare(b.code),
  );
}

export async function listWebhookTypes(
  username: string,
  groupFilter?: WebhookTypeGroup,
): Promise<WebhookTypeRecord[]> {
  const safe = safeUsername(username);
  if (!safe) return [];

  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      const [countRows] = await pool.execute(
        "SELECT COUNT(*) AS cnt FROM co_webhook_types WHERE username = ?",
        [safe],
      );
      const cnt = Number((countRows as Array<{ cnt?: number }>)[0]?.cnt || 0);
      if (cnt === 0) {
        let initialItems: WebhookTypeRecord[] = [];
        if (isU3Enabled()) {
          const u3Raw = await downloadWebhookTypesBackupFromU3(safe);
          if (u3Raw) {
            try {
              const parsed = JSON.parse(u3Raw) as { items?: WebhookTypeRecord[] };
              if (Array.isArray(parsed.items) && parsed.items.length > 0) {
                initialItems = parsed.items;
              }
            } catch {
              // fallback to seeds below
            }
          }
        }
        if (initialItems.length === 0) {
          initialItems = makeSeedRecords(safe);
        }
        for (const seed of initialItems) {
          await pool.execute(
            `INSERT IGNORE INTO co_webhook_types
             (id, username, type_group, code, label, description, is_active, is_system, display_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              seed.id,
              safe,
              seed.group,
              seed.code,
              seed.label,
              seed.description,
              seed.isActive ? 1 : 0,
              seed.isSystem ? 1 : 0,
              seed.displayOrder,
            ],
          );
        }
      }

      const [rows] = await pool.execute(
        "SELECT * FROM co_webhook_types WHERE username = ? ORDER BY type_group ASC, display_order ASC, code ASC",
        [safe],
      );
      const allItems = sortItems((rows as Array<Record<string, unknown>>).map(mapRow));
      writeLocalSnapshotAtomic(safe, allItems, { pendingMysqlSync: false, pendingU3Sync: false });
      return groupFilter ? allItems.filter((t) => t.group === groupFilter) : allItems;
    } catch (error) {
      void recordErrorLog({ source: "webhook-types-store", path: "listWebhookTypes", error });
    }
  }

  // Secondary tier: restore from U3 backup if local cache is empty
  let snapshot = readLocalSnapshot(safe);
  if (snapshot.items.length === 0 && isU3Enabled()) {
    const u3Raw = await downloadWebhookTypesBackupFromU3(safe);
    if (u3Raw) {
      try {
        const parsed = JSON.parse(u3Raw) as { items?: WebhookTypeRecord[] };
        if (Array.isArray(parsed.items) && parsed.items.length > 0) {
          snapshot.items = parsed.items;
          writeLocalSnapshotAtomic(safe, snapshot.items, { pendingMysqlSync: true, pendingU3Sync: false });
        }
      } catch {
        // fallback to seeds
      }
    }
  }

  if (snapshot.items.length === 0) {
    snapshot.items = makeSeedRecords(safe);
    await mirrorSnapshotToU3(safe, snapshot.items, isMysqlEnabled());
  }

  const sorted = sortItems(snapshot.items);
  return groupFilter ? sorted.filter((t) => t.group === groupFilter) : sorted;
}

export async function createWebhookType(
  username: string,
  input: Record<string, unknown>,
): Promise<WebhookTypeRecord> {
  const safe = safeUsername(username);
  const group = normalizeGroup(input.group ?? input.type_group);
  const code = normalizeCode(input.code);
  const label = String(input.label ?? "").trim().slice(0, 120);
  if (!label) throw new WebhookTypeValidationError("Label is required.");
  const description = String(input.description ?? "").trim().slice(0, 255);
  const isActive = input.isActive !== false && input.is_active !== false;
  const displayOrder = Number.isFinite(Number(input.displayOrder ?? input.display_order))
    ? Math.max(0, Math.min(9999, Number(input.displayOrder ?? input.display_order)))
    : 50;

  const all = await listWebhookTypes(safe);
  if (all.some((t) => t.group === group && t.code === code)) {
    throw new WebhookTypeValidationError(`Type code '${code}' already exists in ${group} group.`);
  }

  const now = new Date().toISOString();
  const record: WebhookTypeRecord = {
    id: `wht_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
    username: safe,
    group,
    code,
    label,
    description,
    isActive,
    isSystem: false,
    displayOrder,
    createdAt: now,
    updatedAt: now,
  };

  let mysqlOk = false;
  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO co_webhook_types
         (id, username, type_group, code, label, description, is_active, is_system, display_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [record.id, safe, record.group, record.code, record.label, record.description, record.isActive ? 1 : 0, record.displayOrder],
      );
      mysqlOk = true;
    } catch (error) {
      void recordErrorLog({ source: "webhook-types-store", path: "createWebhookType", error });
    }
  }

  const nextAll = sortItems([...all, record]);
  await mirrorSnapshotToU3(safe, nextAll, isMysqlEnabled() && !mysqlOk);
  return record;
}

export async function updateWebhookType(
  username: string,
  id: string,
  input: Record<string, unknown>,
): Promise<WebhookTypeRecord> {
  const safe = safeUsername(username);
  if (!SAFE_ID_RE.test(id)) throw new WebhookTypeValidationError("Invalid type identifier.");
  const all = await listWebhookTypes(safe);
  const idx = all.findIndex((t) => t.id === id);
  if (idx === -1) throw new WebhookTypeValidationError("Webhook type not found.");

  const current = all[idx];
  const label = input.label !== undefined ? String(input.label).trim().slice(0, 120) : current.label;
  if (!label) throw new WebhookTypeValidationError("Label cannot be empty.");
  const description = input.description !== undefined ? String(input.description).trim().slice(0, 255) : current.description;
  const isActive = input.isActive !== undefined ? Boolean(input.isActive) : current.isActive;
  const displayOrder = input.displayOrder !== undefined && Number.isFinite(Number(input.displayOrder))
    ? Math.max(0, Math.min(9999, Number(input.displayOrder)))
    : current.displayOrder;

  const updated: WebhookTypeRecord = {
    ...current,
    label,
    description,
    isActive,
    displayOrder,
    updatedAt: new Date().toISOString(),
  };

  let mysqlOk = false;
  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.execute(
        `UPDATE co_webhook_types
         SET label = ?, description = ?, is_active = ?, display_order = ?
         WHERE id = ? AND username = ?`,
        [updated.label, updated.description, updated.isActive ? 1 : 0, updated.displayOrder, id, safe],
      );
      mysqlOk = true;
    } catch (error) {
      void recordErrorLog({ source: "webhook-types-store", path: "updateWebhookType", error });
    }
  }

  const nextAll = [...all];
  nextAll[idx] = updated;
  await mirrorSnapshotToU3(safe, sortItems(nextAll), isMysqlEnabled() && !mysqlOk);
  return updated;
}

export async function deleteWebhookType(username: string, id: string): Promise<void> {
  const safe = safeUsername(username);
  if (!SAFE_ID_RE.test(id)) throw new WebhookTypeValidationError("Invalid type identifier.");
  const all = await listWebhookTypes(safe);
  const target = all.find((t) => t.id === id);
  if (!target) throw new WebhookTypeValidationError("Webhook type not found.");
  if (target.isSystem) {
    throw new WebhookTypeValidationError("Built-in system types cannot be deleted. Disable it instead.");
  }

  let mysqlOk = false;
  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.execute("DELETE FROM co_webhook_types WHERE id = ? AND username = ?", [id, safe]);
      mysqlOk = true;
    } catch (error) {
      void recordErrorLog({ source: "webhook-types-store", path: "deleteWebhookType", error });
    }
  }

  const nextAll = all.filter((t) => t.id !== id);
  await mirrorSnapshotToU3(safe, nextAll, isMysqlEnabled() && !mysqlOk);
}
