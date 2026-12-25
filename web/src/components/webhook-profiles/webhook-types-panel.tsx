"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, Edit3, Loader2, Plus, Trash2, X } from "@/components/icons";

export type WebhookTypeItem = {
  id: string;
  group: "section" | "item";
  code: string;
  label: string;
  description: string;
  isActive: boolean;
  isSystem: boolean;
  displayOrder: number;
};

type Props = {
  types: WebhookTypeItem[];
  loading: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  onRefresh: () => Promise<void>;
};

export function WebhookTypesPanel({ types, loading, canCreate, canUpdate, canDelete, onRefresh }: Props) {
  const [groupTab, setGroupTab] = useState<"section" | "item">("section");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<WebhookTypeItem | null>(null);
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [displayOrder, setDisplayOrder] = useState("10");
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const visible = types.filter((t) => t.group === groupTab);

  function openCreate() {
    setEditing(null);
    setCode("");
    setLabel("");
    setDescription("");
    setDisplayOrder(String((visible.length + 1) * 1));
    setIsActive(true);
    setError(null);
    setFormOpen(true);
  }

  function openEdit(item: WebhookTypeItem) {
    setEditing(item);
    setCode(item.code);
    setLabel(item.label);
    setDescription(item.description);
    setDisplayOrder(String(item.displayOrder));
    setIsActive(item.isActive);
    setError(null);
    setFormOpen(true);
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload = editing
        ? { label, description, displayOrder: Number(displayOrder) || 0, isActive }
        : { group: groupTab, code, label, description, displayOrder: Number(displayOrder) || 0, isActive };
      const res = await fetch(editing ? `/api/webhook-types/${encodeURIComponent(editing.id)}` : "/api/webhook-types", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan tipe.");
      setFormOpen(false);
      setNotice(editing ? `Tipe ${editing.code} diperbarui.` : `Tipe ${code.toUpperCase()} ditambahkan.`);
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan tipe.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(item: WebhookTypeItem) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/webhook-types/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal mengubah status.");
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengubah status.");
    }
  }

  async function handleDelete(item: WebhookTypeItem) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/webhook-types/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menghapus tipe.");
      setNotice(`Tipe ${item.code} dihapus.`);
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menghapus tipe.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-md border border-border bg-background p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setGroupTab("section")}
            className={`rounded px-3 py-1.5 font-medium transition ${
              groupTab === "section" ? "bg-foreground text-background" : "text-muted hover:text-foreground"
            }`}
          >
            Section Types ({types.filter((t) => t.group === "section").length})
          </button>
          <button
            type="button"
            onClick={() => setGroupTab("item")}
            className={`rounded px-3 py-1.5 font-medium transition ${
              groupTab === "item" ? "bg-foreground text-background" : "text-muted hover:text-foreground"
            }`}
          >
            Item Types ({types.filter((t) => t.group === "item").length})
          </button>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-foreground px-3 py-1.5 text-xs font-medium text-background hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah {groupTab === "section" ? "Section Type" : "Item Type"}
          </button>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="overflow-x-auto rounded-md border border-border bg-surface">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-background/60 text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Code</th>
              <th className="px-3 py-2 font-medium">Label</th>
              <th className="px-3 py-2 font-medium">Deskripsi</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted">
                  <Loader2 className="mx-auto h-4 w-4 animate-spin" />
                </td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted">
                  Belum ada data tipe.
                </td>
              </tr>
            ) : (
              visible.map((item) => (
                <tr key={item.id} className="hover:bg-surface-hover/50">
                  <td className="px-3 py-2 font-mono text-[11px] font-medium text-foreground">
                    {item.code}
                    {item.isSystem && (
                      <span className="ml-1.5 rounded border border-border bg-background px-1 py-0.5 text-[9px] font-normal text-muted">
                        System
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-foreground">{item.label}</td>
                  <td className="px-3 py-2 text-muted">{item.description || "-"}</td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      disabled={!canUpdate}
                      onClick={() => handleToggle(item)}
                      className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                        item.isActive
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-border bg-background text-muted"
                      } disabled:cursor-not-allowed`}
                    >
                      {item.isActive ? "Aktif" : "Nonaktif"}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-1">
                      {canUpdate && (
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          title="Edit"
                          className="rounded border border-border p-1 text-muted hover:text-foreground"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {canDelete && !item.isSystem && (
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          title="Hapus"
                          className="rounded border border-border p-1 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-md border border-border bg-surface p-4 shadow-lg">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                {editing ? `Edit ${editing.code}` : `Tambah ${groupTab === "section" ? "Section Type" : "Item Type"}`}
              </h3>
              <button type="button" onClick={() => setFormOpen(false)} className="text-muted hover:text-foreground">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-muted">Code (A-Z, 0-9, _)</label>
                <input
                  type="text"
                  disabled={Boolean(editing)}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"))}
                  placeholder={groupTab === "section" ? "mis. GALLERY" : "mis. CODE_BLOCK"}
                  className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground disabled:opacity-60"
                />
              </div>
              <div>
                <label className="mb-1 block text-muted">Label</label>
                <input
                  type="text"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="mis. Standard Card (Default)"
                  className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block text-muted">Deskripsi</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Penjelasan singkat penggunaan tipe ini"
                  className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
                />
              </div>
              <div className="flex items-center gap-4">
                <div className="w-28">
                  <label className="mb-1 block text-muted">Urutan</label>
                  <input
                    type="number"
                    value={displayOrder}
                    onChange={(e) => setDisplayOrder(e.target.value)}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
                  />
                </div>
                <label className="mt-4 flex items-center gap-2 text-foreground">
                  <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
                  Aktif
                </label>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-md border border-border px-3 py-1.5 text-xs text-muted hover:text-foreground"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background hover:opacity-90 disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
