"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "@/components/icons";

interface FallbackTokenItem {
  id: string;
  token: string;
  exampleOutput: string;
  description: string;
  category: "extraction_default" | "webhook" | "general";
  kind: "dynamic" | "static";
  selectable: boolean;
  isSystem: boolean;
  sortOrder: number;
  active: boolean;
}

const EMPTY_FORM = {
  token: "",
  exampleOutput: "",
  description: "",
  category: "extraction_default" as "extraction_default" | "webhook" | "general",
  kind: "dynamic" as "dynamic" | "static",
  selectable: true,
  sortOrder: 100,
  active: true,
};

export function FallbackTokensPanel() {
  const [items, setItems] = useState<FallbackTokenItem[]>([]);
  const [source, setSource] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/extraction-fallback-tokens", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || "Gagal memuat data.");
      setItems(Array.isArray(data.items) ? data.items : []);
      setSource(String(data.source || ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const method = editingId ? "PUT" : "POST";
      const { token: tokenValue, ...restForm } = form;
      const payload = editingId ? { id: editingId, tokenValue, ...restForm } : { tokenValue, ...restForm };
      const res = await fetch("/api/admin/extraction-fallback-tokens", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || "Gagal menyimpan.");
      setNotice(editingId ? "Token diperbarui." : "Token ditambahkan.");
      setEditingId(null);
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/admin/extraction-fallback-tokens?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || "Gagal menghapus.");
      setNotice("Token dihapus.");
      if (editingId === id) {
        setEditingId(null);
        setForm(EMPTY_FORM);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus.");
    }
  }

  function startEdit(item: FallbackTokenItem) {
    setEditingId(item.id);
    setForm({
      token: item.token,
      exampleOutput: item.exampleOutput,
      description: item.description,
      category: item.category || "extraction_default",
      kind: item.kind,
      selectable: item.selectable,
      sortOrder: item.sortOrder,
      active: item.active,
    });
    setNotice("");
    setError("");
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-medium text-foreground">Fallback Tokens</h1>
          <p className="text-xs text-muted">
            Master data format fallback dinamis untuk modal informasi (i) pada Portal Extraction Schema Editor.
          </p>
        </div>
        {source && (
          <span className="rounded border border-border bg-surface px-2 py-0.5 font-mono text-[11px] uppercase text-muted">
            SOT: {source}
          </span>
        )}
      </div>

      {error && (
        <div className="rounded border border-destructive/40 bg-destructive-soft px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded border border-border bg-surface px-3 py-2 text-xs text-foreground">
          {notice}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3 rounded-md border border-border bg-surface p-4 text-xs">
        <div className="text-xs font-medium text-foreground">
          {editingId ? "Edit Fallback Token" : "Tambah Fallback Token"}
        </div>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          <input
            type="text"
            required
            placeholder="Token (mis. {{now:DD/MM/YYYY}})"
            value={form.token}
            onChange={(e) => setForm((f) => ({ ...f, token: e.target.value }))}
            className="rounded border border-border bg-background px-2.5 py-1.5 font-mono text-foreground"
          />
          <input
            type="text"
            placeholder="Hasil contoh (mis. 27/12/2026)"
            value={form.exampleOutput}
            onChange={(e) => setForm((f) => ({ ...f, exampleOutput: e.target.value }))}
            className="rounded border border-border bg-background px-2.5 py-1.5 text-foreground"
          />
          <input
            type="text"
            placeholder="Keterangan singkat (opsional)"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            className="rounded border border-border bg-background px-2.5 py-1.5 text-foreground"
          />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <select
            value={form.category}
            onChange={(e) => {
              const category =
                e.target.value === "webhook" || e.target.value === "general"
                  ? e.target.value
                  : "extraction_default";
              setForm((f) => ({ ...f, category }));
            }}
            className="rounded border border-border bg-background px-2 py-1 text-foreground"
          >
            <option value="extraction_default">category: extraction_default</option>
            <option value="webhook">category: webhook</option>
            <option value="general">category: general</option>
          </select>
          <select
            value={form.kind}
            onChange={(e) => {
              const kind = e.target.value === "static" ? "static" : "dynamic";
              setForm((f) => ({ ...f, kind, selectable: kind === "dynamic" ? f.selectable : false }));
            }}
            className="rounded border border-border bg-background px-2 py-1 text-foreground"
          >
            <option value="dynamic">dynamic (regex / token)</option>
            <option value="static">static (didukung teks biasa)</option>
          </select>
          <input
            type="number"
            min={0}
            max={99999}
            value={form.sortOrder}
            onChange={(e) => setForm((f) => ({ ...f, sortOrder: Number(e.target.value) || 0 }))}
            className="w-24 rounded border border-border bg-background px-2 py-1 text-foreground"
            placeholder="Urutan"
          />
          <label className="flex items-center gap-1.5 text-muted">
            <input
              type="checkbox"
              disabled={form.kind === "static"}
              checked={form.kind === "dynamic" && form.selectable}
              onChange={(e) => setForm((f) => ({ ...f, selectable: e.target.checked }))}
              className="h-3.5 w-3.5 accent-brand"
            />
            Bisa dipilih
          </label>
          <label className="flex items-center gap-1.5 text-muted">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
              className="h-3.5 w-3.5 accent-brand"
            />
            Aktif
          </label>
          <div className="ml-auto flex items-center gap-2">
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm(EMPTY_FORM);
                }}
                className="rounded border border-border px-2.5 py-1 text-muted hover:bg-surface-hover"
              >
                Batal
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded border border-border bg-foreground px-3 py-1 font-medium text-background disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              {editingId ? "Simpan" : "Tambah"}
            </button>
          </div>
        </div>
      </form>

      <div className="overflow-x-auto rounded-md border border-border bg-surface">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-surface-hover text-faint">
            <tr>
              <th className="px-3 py-2 font-medium">Token</th>
              <th className="px-3 py-2 font-medium">Hasil contoh</th>
              <th className="px-3 py-2 font-medium">Kategori</th>
              <th className="px-3 py-2 font-medium">Tipe</th>
              <th className="px-3 py-2 font-medium">Urutan</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted">
                  Memuat...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted">
                  Belum ada data.
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.id} className="hover:bg-surface-hover">
                  <td className="px-3 py-2 font-mono text-foreground">{item.token}</td>
                  <td className="px-3 py-2 text-muted">{item.exampleOutput}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-muted">{item.category}</td>
                  <td className="px-3 py-2 text-muted">
                    {item.kind === "static" ? "didukung teks biasa" : item.selectable ? "dynamic (pilih)" : "dynamic"}
                    {item.isSystem ? " · sistem" : ""}
                  </td>
                  <td className="px-3 py-2 text-muted">{item.sortOrder}</td>
                  <td className="px-3 py-2 text-muted">{item.active ? "Aktif" : "Nonaktif"}</td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => startEdit(item)}
                        className="rounded border border-border px-2 py-0.5 text-[11px] text-foreground hover:bg-background"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={item.isSystem}
                        title={item.isSystem ? "Item bawaan sistem tidak bisa dihapus — nonaktifkan lewat status Aktif" : `Hapus ${item.token}`}
                        aria-label={`Hapus ${item.token}`}
                        onClick={() => void handleDelete(item.id)}
                        className="rounded p-1 text-destructive hover:bg-destructive-soft disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
