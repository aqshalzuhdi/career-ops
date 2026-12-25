"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "@/components/icons";
import type { WebhookHeadingRule } from "@/lib/scheduled-jobs";
import type { WebhookTypeItem } from "@/components/webhook-profiles/webhook-types-panel";

export type KvRow = { key: string; value: string };
export type FieldTypeRow = {
  field: string;
  type: "string" | "number" | "boolean" | "iso_date" | "first_string" | "array";
};

export const FALLBACK_SECTION_CODES = ["TEXT", "HEADING", "CALLOUT", "H_SCROLL"];
export const FALLBACK_ITEM_CODES = [
  "PARAGRAPH",
  "UNORDERED_LIST",
  "ORDERED_LIST",
  "CHECKLIST",
  "BADGE",
  "BADGE_CHECK",
  "QUOTE",
  "CALLOUT",
];

const INCLUDE_SUGGESTIONS = ["title", "company", "location", "salary", "postedAt", "url", "sections", "category", "email", "applyUrl"];

const SECTION_SCHEMA_FIELDS = [
  { key: "sectionsKey", label: "Sections Array Key", placeholder: "sections" },
  { key: "sectionTypeKey", label: "Section Type Key", placeholder: "section_type" },
  { key: "titleKey", label: "Section Title Key", placeholder: "title" },
  { key: "itemsKey", label: "Items Array Key", placeholder: "items" },
  { key: "itemTypeKey", label: "Item Type Key", placeholder: "item_type" },
  { key: "contentKey", label: "Item Content Key", placeholder: "content" },
  { key: "orderKey", label: "Display Order Key", placeholder: "display_order" },
] as const;

export function objToKvRows(obj: Record<string, unknown> | undefined): KvRow[] {
  if (!obj || typeof obj !== "object") return [];
  return Object.entries(obj).map(([key, value]) => ({
    key,
    value: typeof value === "string" ? value : JSON.stringify(value),
  }));
}

export function kvRowsToObj(rows: KvRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    const k = r.key.trim();
    if (!k) continue;
    out[k] = r.value;
  }
  return out;
}

export function objToFieldTypeRows(
  obj: Record<string, FieldTypeRow["type"]> | undefined
): FieldTypeRow[] {
  if (!obj || typeof obj !== "object") return [];
  return Object.entries(obj).map(([field, type]) => ({ field, type }));
}

export function fieldTypeRowsToObj(
  rows: FieldTypeRow[]
): Record<string, FieldTypeRow["type"]> {
  const out: Record<string, FieldTypeRow["type"]> = {};
  for (const r of rows) {
    const f = r.field.trim();
    if (!f) continue;
    out[f] = r.type;
  }
  return out;
}

export function HeadingRulesBuilder({
  rows,
  sectionTypes,
  itemTypes,
  onChange,
  onReset,
}: {
  rows: WebhookHeadingRule[];
  sectionTypes: WebhookTypeItem[];
  itemTypes: WebhookTypeItem[];
  onChange: (next: WebhookHeadingRule[]) => void;
  onReset: () => void;
}) {
  const secOptions = sectionTypes.length > 0
    ? sectionTypes.filter((t) => t.isActive)
    : FALLBACK_SECTION_CODES.map((c) => ({ code: c, label: c }));
  const itmOptions = itemTypes.length > 0
    ? itemTypes.filter((t) => t.isActive)
    : FALLBACK_ITEM_CODES.map((c) => ({ code: c, label: c }));

  const [aliasesDrafts, setAliasesDrafts] = useState<string[]>(() =>
    rows.map((r) => (r.aliases || []).join(", "))
  );

  useEffect(() => {
    setAliasesDrafts((prev) =>
      rows.map((r, i) => {
        const joined = (r.aliases || []).join(", ");
        const cur = prev[i];
        if (cur === undefined) return joined;
        const parsedCur = cur.split(",").map((s) => s.trim()).filter(Boolean).join(", ");
        return parsedCur === joined ? cur : joined;
      })
    );
  }, [rows]);

  function updateRow(idx: number, patch: Partial<WebhookHeadingRule>) {
    const next = rows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    onChange(next);
  }

  return (
    <div className="space-y-2 rounded-md border border-border bg-background/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-medium text-foreground">Heading Rules (Normalizer)</div>
          <p className="text-[10px] text-faint">
            Pilih tipe Section &amp; Item dari Master Data. Pisahkan alias dengan koma (contoh: Kualifikasi, Requirements).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onReset}
            className="text-[11px] text-faint hover:text-foreground"
          >
            Reset default
          </button>
          <button
            type="button"
            onClick={() =>
              onChange([
                ...rows,
                { sectionType: "TEXT", itemType: "UNORDERED_LIST", title: "", aliases: [] },
              ])
            }
            className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px] text-foreground hover:bg-surface-hover"
          >
            <Plus className="h-3 w-3" />
            Tambah Rule
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="py-2 text-[11px] text-muted">Belum ada heading rule. Klik &quot;Tambah Rule&quot;.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((row, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 gap-2 rounded border border-border bg-surface p-2 md:grid-cols-12"
            >
              <div className="md:col-span-3">
                <label className="mb-0.5 block text-[10px] text-faint">Section Type</label>
                <select
                  value={row.sectionType}
                  onChange={(e) => updateRow(idx, { sectionType: e.target.value })}
                  className="w-full rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                >
                  {secOptions.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.code} — {opt.label}
                    </option>
                  ))}
                  {!secOptions.some((o) => o.code === row.sectionType) && (
                    <option value={row.sectionType}>{row.sectionType}</option>
                  )}
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="mb-0.5 block text-[10px] text-faint">Item Type</label>
                <select
                  value={row.itemType || "UNORDERED_LIST"}
                  onChange={(e) => updateRow(idx, { itemType: e.target.value })}
                  className="w-full rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                >
                  {itmOptions.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.code} — {opt.label}
                    </option>
                  ))}
                  {row.itemType && !itmOptions.some((o) => o.code === row.itemType) && (
                    <option value={row.itemType}>{row.itemType}</option>
                  )}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="mb-0.5 block text-[10px] text-faint">Title Output</label>
                <input
                  type="text"
                  value={row.title}
                  onChange={(e) => updateRow(idx, { title: e.target.value })}
                  placeholder="Requirements"
                  className="w-full rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                />
              </div>
              <div className="md:col-span-3">
                <label className="mb-0.5 block text-[10px] text-faint">Aliases (koma)</label>
                <input
                  type="text"
                  value={aliasesDrafts[idx] ?? (row.aliases || []).join(", ")}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setAliasesDrafts((prev) => {
                      const copy = [...prev];
                      copy[idx] = raw;
                      return copy;
                    });
                    updateRow(idx, {
                      aliases: raw
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    });
                  }}
                  placeholder="Kualifikasi, Syarat, Requirements"
                  className="w-full rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                />
              </div>
              <div className="flex items-end justify-end md:col-span-1">
                <button
                  type="button"
                  onClick={() => onChange(rows.filter((_, i) => i !== idx))}
                  title="Hapus rule"
                  className="rounded border border-border p-1.5 text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function KeyValueRowsBuilder({
  title,
  hint,
  keyPlaceholder,
  valuePlaceholder,
  rows,
  onChange,
}: {
  title: string;
  hint: string;
  keyPlaceholder: string;
  valuePlaceholder: string;
  rows: KvRow[];
  onChange: (next: KvRow[]) => void;
}) {
  return (
    <div className="space-y-2 rounded-md border border-border bg-background/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-medium text-foreground">{title}</div>
          <p className="text-[10px] text-faint">{hint}</p>
        </div>
        <button
          type="button"
          onClick={() => onChange([...rows, { key: "", value: "" }])}
          className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px] text-foreground hover:bg-surface-hover"
        >
          <Plus className="h-3 w-3" />
          Tambah
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="text-[11px] text-faint">Belum ada aturan.</p>
      ) : (
        <div className="space-y-1.5">
          {rows.map((row, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
              <input
                type="text"
                value={row.key}
                onChange={(e) =>
                  onChange(rows.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r)))
                }
                placeholder={keyPlaceholder}
                className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground"
              />
              <span className="text-faint">→</span>
              <input
                type="text"
                value={row.value}
                onChange={(e) =>
                  onChange(rows.map((r, i) => (i === idx ? { ...r, value: e.target.value } : r)))
                }
                placeholder={valuePlaceholder}
                className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground"
              />
              <button
                type="button"
                onClick={() => onChange(rows.filter((_, i) => i !== idx))}
                className="rounded border border-border p-1 text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function FieldTypesBuilder({
  rows,
  onChange,
}: {
  rows: FieldTypeRow[];
  onChange: (next: FieldTypeRow[]) => void;
}) {
  return (
    <div className="space-y-2 rounded-md border border-border bg-background/50 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-medium text-foreground">Field Type Rules</div>
          <p className="text-[10px] text-faint">
            Konversi tipe otomatis (contoh: postedAt → iso_date, salary → number).
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange([...rows, { field: "", type: "string" }])}
          className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px] text-foreground hover:bg-surface-hover"
        >
          <Plus className="h-3 w-3" />
          Tambah
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="text-[11px] text-faint">Belum ada aturan konversi tipe.</p>
      ) : (
        <div className="space-y-1.5">
          {rows.map((row, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
              <input
                type="text"
                value={row.field}
                onChange={(e) =>
                  onChange(rows.map((r, i) => (i === idx ? { ...r, field: e.target.value } : r)))
                }
                placeholder="nama_field (mis. postedAt)"
                className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground"
              />
              <select
                value={row.type}
                onChange={(e) =>
                  onChange(
                    rows.map((r, i) =>
                      i === idx ? { ...r, type: e.target.value as FieldTypeRow["type"] } : r
                    )
                  )
                }
                className="w-36 rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground"
              >
                <option value="string">string</option>
                <option value="number">number</option>
                <option value="boolean">boolean</option>
                <option value="iso_date">iso_date</option>
                <option value="first_string">first_string</option>
                <option value="array">array</option>
              </select>
              <button
                type="button"
                onClick={() => onChange(rows.filter((_, i) => i !== idx))}
                className="rounded border border-border p-1 text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function IncludeFieldsBuilder({
  fields,
  onChange,
}: {
  fields: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  function addField(raw: string) {
    const clean = raw.trim();
    if (!clean || fields.includes(clean)) return;
    onChange([...fields, clean]);
    setDraft("");
  }

  return (
    <div className="space-y-2 rounded-md border border-border bg-background/50 p-3">
      <div>
        <div className="font-medium text-foreground">Include Fields (opsional)</div>
        <p className="text-[10px] text-faint">Kosongkan untuk mengirim semua field. Klik saran cepat atau ketik custom.</p>
      </div>
      <div className="flex flex-wrap gap-1">
        {INCLUDE_SUGGESTIONS.filter((s) => !fields.includes(s)).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => addField(s)}
            className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted hover:text-foreground"
          >
            + {s}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addField(draft);
            }
          }}
          placeholder="Nama field custom (Enter untuk tambah)"
          className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground"
        />
        <button
          type="button"
          onClick={() => addField(draft)}
          className="rounded border border-border bg-surface px-2.5 py-1 text-[11px] text-foreground hover:bg-surface-hover"
        >
          Tambah
        </button>
      </div>
      {fields.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {fields.map((f) => (
            <span
              key={f}
              className="inline-flex items-center gap-1 rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-foreground"
            >
              {f}
              <button
                type="button"
                onClick={() => onChange(fields.filter((x) => x !== f))}
                className="text-faint hover:text-foreground"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function SectionSchemaBuilder({
  schema,
  onChange,
}: {
  schema: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  return (
    <div className="space-y-2 rounded-md border border-border bg-background/50 p-3">
      <div>
        <div className="font-medium text-foreground">Section Output Keys (opsional)</div>
        <p className="text-[10px] text-faint">Ubah nama key output normalizer jika endpoint target memakai skema berbeda.</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {SECTION_SCHEMA_FIELDS.map((f) => (
          <div key={f.key}>
            <label className="mb-0.5 block text-[10px] text-faint">{f.label}</label>
            <input
              type="text"
              value={schema[f.key] || ""}
              onChange={(e) => {
                const next = { ...schema };
                if (e.target.value.trim()) next[f.key] = e.target.value.trim();
                else delete next[f.key];
                onChange(next);
              }}
              placeholder={f.placeholder}
              className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground"
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export type UrlExtractRuleRow = {
  targetField: string;
  matchType: "prefix" | "contains" | "regex";
  pattern: string;
  stripPrefix?: string;
  pick?: "first" | "all";
  stripQuery?: boolean;
};

const URL_EXTRACT_PRESETS: Array<{ label: string; rule: UrlExtractRuleRow }> = [
  {
    label: "WhatsApp",
    rule: { targetField: "whatsapp", matchType: "contains", pattern: "wa.me", stripPrefix: "", pick: "first", stripQuery: false },
  },
  {
    label: "Phone (tel:)",
    rule: { targetField: "phone", matchType: "prefix", pattern: "tel:", stripPrefix: "tel:", pick: "first", stripQuery: true },
  },
  {
    label: "Instagram",
    rule: { targetField: "instagram_url", matchType: "contains", pattern: "instagram.com", stripPrefix: "", pick: "first", stripQuery: true },
  },
  {
    label: "LinkedIn",
    rule: { targetField: "linkedin_url", matchType: "contains", pattern: "linkedin.com", stripPrefix: "", pick: "first", stripQuery: true },
  },
  {
    label: "Semua HTTP(S)",
    rule: { targetField: "http_links", matchType: "prefix", pattern: "http", stripPrefix: "", pick: "all", stripQuery: false },
  },
];

export function UrlExtractRulesBuilder({
  rows,
  onChange,
}: {
  rows: UrlExtractRuleRow[];
  onChange: (next: UrlExtractRuleRow[]) => void;
}) {
  return (
    <div className="space-y-2 rounded-md border border-border bg-background/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-medium text-foreground">Dynamic URL Extract Rules (opsional)</div>
          <p className="text-[10px] text-faint">
            Ekstrak link apapun dari array <code>url</code> (selain default <code>email</code> &amp; <code>applyUrl</code>) ke field custom tanpa perlu patch baru.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            onChange([
              ...rows,
              { targetField: "", matchType: "contains", pattern: "", stripPrefix: "", pick: "first", stripQuery: false },
            ])
          }
          className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px] text-foreground hover:bg-surface-hover"
        >
          <Plus className="h-3 w-3" />
          Tambah Rule
        </button>
      </div>

      <div className="flex flex-wrap gap-1">
        {URL_EXTRACT_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => {
              if (!rows.some((r) => r.targetField === preset.rule.targetField)) {
                onChange([...rows, { ...preset.rule }]);
              }
            }}
            className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted hover:text-foreground"
          >
            + {preset.label}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="text-[11px] text-faint">Belum ada aturan ekstraksi URL tambahan.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((row, idx) => (
            <div key={idx} className="grid grid-cols-1 gap-1.5 rounded border border-border bg-surface p-2 md:grid-cols-12">
              <div className="md:col-span-2">
                <label className="mb-0.5 block text-[10px] text-faint">Target Field</label>
                <input
                  type="text"
                  value={row.targetField}
                  onChange={(e) =>
                    onChange(rows.map((r, i) => (i === idx ? { ...r, targetField: e.target.value } : r)))
                  }
                  placeholder="whatsapp"
                  className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-0.5 block text-[10px] text-faint">Match</label>
                <select
                  value={row.matchType}
                  onChange={(e) =>
                    onChange(
                      rows.map((r, i) =>
                        i === idx ? { ...r, matchType: e.target.value as UrlExtractRuleRow["matchType"] } : r
                      )
                    )
                  }
                  className="w-full rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                >
                  <option value="contains">contains</option>
                  <option value="prefix">prefix</option>
                  <option value="regex">regex</option>
                </select>
              </div>
              <div className="md:col-span-3">
                <label className="mb-0.5 block text-[10px] text-faint">Pattern</label>
                <input
                  type="text"
                  value={row.pattern}
                  onChange={(e) =>
                    onChange(rows.map((r, i) => (i === idx ? { ...r, pattern: e.target.value } : r)))
                  }
                  placeholder="wa.me / tel: / instagram.com"
                  className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-0.5 block text-[10px] text-faint">Strip Prefix</label>
                <input
                  type="text"
                  value={row.stripPrefix || ""}
                  onChange={(e) =>
                    onChange(rows.map((r, i) => (i === idx ? { ...r, stripPrefix: e.target.value } : r)))
                  }
                  placeholder="tel: (opsional)"
                  className="w-full rounded border border-border bg-background px-2 py-1 font-mono text-[11px] text-foreground"
                />
              </div>
              <div className="md:col-span-2 flex flex-col justify-between gap-1">
                <select
                  value={row.pick || "first"}
                  onChange={(e) =>
                    onChange(
                      rows.map((r, i) =>
                        i === idx ? { ...r, pick: e.target.value === "all" ? "all" : "first" } : r
                      )
                    )
                  }
                  className="w-full rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground"
                >
                  <option value="first">Ambil pertama</option>
                  <option value="all">Ambil semua (array)</option>
                </select>
                <label className="flex items-center gap-1 text-[10px] text-muted">
                  <input
                    type="checkbox"
                    checked={row.stripQuery === true}
                    onChange={(e) =>
                      onChange(rows.map((r, i) => (i === idx ? { ...r, stripQuery: e.target.checked } : r)))
                    }
                  />
                  Buang ?query
                </label>
              </div>
              <div className="flex items-center justify-end md:col-span-1">
                <button
                  type="button"
                  onClick={() => onChange(rows.filter((_, i) => i !== idx))}
                  title="Hapus rule"
                  className="rounded border border-border p-1.5 text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
