import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { recordErrorLog } from "@/lib/error-logger";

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

function readLocalTypes(username: string): WebhookTypeRecord[] {
  const file = localFilePath(username);
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { items?: WebhookTypeRecord[] };
    return Array.isArray(raw?.items) ? raw.items : [];
  } catch {
    return [];
  }
}

function writeLocalTypesAtomic(username: string, items: WebhookTypeRecord[]): void {
  const file = localFilePath(username);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomUUID().slice(0, 8)}`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 2)}\n`, "utf8");
    fs.renameSync(tmp, file);
  } finally {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

function makeSeedRecords(username: string): WebhookTypeRecord[] {
  const now = new Date().toISOString();
  const safe = safeUsername(username);
  return DEFAULT_SEED_TYPES.map((t) => ({
    id: `wht_${t.group}_${t.code.toLowerCase()}`,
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

export async function listWebhookTypes(
  username: string,
  groupFilter?: WebhookTypeGroup
): Promise<WebhookTypeRecord[]> {
  const safe = safeUsername(username);
  if (!safe) return [];

  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      const [countRows] = await pool.execute(
        "SELECT COUNT(*) AS cnt FROM co_webhook_types WHERE username = ?",
        [safe]
      );
      const cnt = Number((countRows as Array<{ cnt?: number }>)[0]?.cnt || 0);
      if (cnt === 0) {
        const seeds = makeSeedRecords(safe);
        for (const seed of seeds) {
          await pool.execute(
            `INSERT IGNORE INTO co_webhook_types
             (id, username, type_group, code, label, description, is_active, is_system, display_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              `${seed.id}_${safe.slice(0, 8)}`,
              safe,
              seed.group,
              seed.code,
              seed.label,
              seed.description,
              seed.isActive ? 1 : 0,
              seed.isSystem ? 1 : 0,
              seed.displayOrder,
            ]
          );
        }
      }

      const [rows] = groupFilter
        ? await pool.execute(
            "SELECT * FROM co_webhook_types WHERE username = ? AND type_group = ? ORDER BY display_order ASC, code ASC",
            [safe, groupFilter]
          )
        : await pool.execute(
            "SELECT * FROM co_webhook_types WHERE username = ? ORDER BY type_group ASC, display_order ASC, code ASC",
            [safe]
          );
      const items = (rows as Array<Record<string, unknown>>).map(mapRow);
      writeLocalTypesAtomic(safe, groupFilter ? readLocalTypes(safe) : items);
      return items;
    } catch (error) {
      void recordErrorLog({ source: "webhook-types-store", path: "listWebhookTypes", error });
    }
  }

  let items = readLocalTypes(safe);
  if (items.length === 0) {
    items = makeSeedRecords(safe);
    writeLocalTypesAtomic(safe, items);
  }
  const filtered = groupFilter ? items.filter((t) => t.group === groupFilter) : items;
  return filtered.sort((a, b) => a.group.localeCompare(b.group) || a.displayOrder - b.displayOrder || a.code.localeCompare(b.code));
}

export async function createWebhookType(
  username: string,
  input: Record<string, unknown>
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

  const existing = await listWebhookTypes(safe, group);
  if (existing.some((t) => t.code === code)) {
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

  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO co_webhook_types
         (id, username, type_group, code, label, description, is_active, is_system, display_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [record.id, safe, record.group, record.code, record.label, record.description, record.isActive ? 1 : 0, record.displayOrder]
      );
      return record;
    } catch (error) {
      void recordErrorLog({ source: "webhook-types-store", path: "createWebhookType", error });
    }
  }

  const all = await listWebhookTypes(safe);
  all.push(record);
  writeLocalTypesAtomic(safe, all);
  return record;
}

export async function updateWebhookType(
  username: string,
  id: string,
  input: Record<string, unknown>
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

  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.execute(
        `UPDATE co_webhook_types
         SET label = ?, description = ?, is_active = ?, display_order = ?
         WHERE id = ? AND username = ?`,
        [updated.label, updated.description, updated.isActive ? 1 : 0, updated.displayOrder, id, safe]
      );
      return updated;
    } catch (error) {
      void recordErrorLog({ source: "webhook-types-store", path: "updateWebhookType", error });
    }
  }

  all[idx] = updated;
  writeLocalTypesAtomic(safe, all);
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

  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.execute("DELETE FROM co_webhook_types WHERE id = ? AND username = ?", [id, safe]);
      return;
    } catch (error) {
      void recordErrorLog({ source: "webhook-types-store", path: "deleteWebhookType", error });
    }
  }

  writeLocalTypesAtomic(
    safe,
    all.filter((t) => t.id !== id)
  );
}
