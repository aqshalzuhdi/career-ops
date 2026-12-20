"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, Loader2, Pencil, Plus, RefreshCw, Search, Trash2, X } from "@/components/icons";
import { confirmAction, notifyMsg } from "@/lib/swal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { MarkdownLite } from "@/components/prompts/markdown-lite";
import type { PromptGuideItem, PromptGuideItemType } from "@/lib/prompt-guide-defaults";

type Perms = {
  create: boolean;
  update: boolean;
  delete: boolean;
};

export function AdminPromptGuidePanel() {
  const [items, setItems] = useState<PromptGuideItem[]>([]);
  const [source, setSource] = useState<"mysql" | "fallback">("mysql");
  const [perms, setPerms] = useState<Perms>({ create: false, update: false, delete: false });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [tabFilter, setTabFilter] = useState<string>("all");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<"edit" | "preview">("edit");

  const [formTabKey, setFormTabKey] = useState("tutorial");
  const [formTabLabel, setFormTabLabel] = useState("Cara Pakai & Customize");
  const [formItemType, setFormItemType] = useState<PromptGuideItemType>("card");
  const [formTitle, setFormTitle] = useState("");
  const [formContentMd, setFormContentMd] = useState("");
  const [formMetaName, setFormMetaName] = useState("");
  const [formMetaTemp, setFormMetaTemp] = useState("0.2");
  const [formMetaHumanize, setFormMetaHumanize] = useState("Sanitize");
  const [formMetaDesc, setFormMetaDesc] = useState("");
  const [formMetaBestFor, setFormMetaBestFor] = useState("");
  const [formSortOrder, setFormSortOrder] = useState("10");
  const [formPublished, setFormPublished] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/prompt-guide");
      const data = await res.json();
      if (!res.ok) {
        notifyMsg({ text: data.error || "Gagal memuat Dynamic Prompt Guide.", tone: "error" });
        return;
      }
      setItems(Array.isArray(data.items) ? data.items : []);
      setSource(data.source === "fallback" ? "fallback" : "mysql");
      setPerms({
        create: Boolean(data.permissions?.create),
        update: Boolean(data.permissions?.update),
        delete: Boolean(data.permissions?.delete),
      });
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const tabOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const it of items) {
      if (!map.has(it.tabKey)) map.set(it.tabKey, it.tabLabel || it.tabKey);
    }
    return Array.from(map.entries()).map(([key, label]) => ({ key, label }));
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (tabFilter !== "all" && it.tabKey !== tabFilter) return false;
      if (!q) return true;
      return (
        it.title.toLowerCase().includes(q) ||
        it.tabKey.toLowerCase().includes(q) ||
        it.tabLabel.toLowerCase().includes(q) ||
        it.contentMd.toLowerCase().includes(q) ||
        String(it.meta?.name || "").toLowerCase().includes(q) ||
        String(it.meta?.desc || "").toLowerCase().includes(q)
      );
    });
  }, [items, query, tabFilter]);

  function openCreate() {
    setEditingId(null);
    setPreviewMode("edit");
    setFormTabKey(tabFilter !== "all" ? tabFilter : "tutorial");
    const matchedLabel = tabOptions.find((t) => t.key === tabFilter)?.label;
    setFormTabLabel(matchedLabel || "Cara Pakai & Customize");
    setFormItemType(tabFilter === "preset" ? "table_row" : "card");
    setFormTitle("");
    setFormContentMd("");
    setFormMetaName("");
    setFormMetaTemp("0.2");
    setFormMetaHumanize("Sanitize");
    setFormMetaDesc("");
    setFormMetaBestFor("");
    setFormSortOrder("50");
    setFormPublished(true);
    setModalOpen(true);
  }

  function openEdit(it: PromptGuideItem) {
    setEditingId(it.id);
    setPreviewMode("edit");
    setFormTabKey(it.tabKey);
    setFormTabLabel(it.tabLabel);
    setFormItemType(it.itemType);
    setFormTitle(it.title);
    setFormContentMd(it.contentMd || "");
    setFormMetaName(it.meta?.name || it.title);
    setFormMetaTemp(it.meta?.temp || "");
    setFormMetaHumanize(it.meta?.humanize || "");
    setFormMetaDesc(it.meta?.desc || "");
    setFormMetaBestFor(it.meta?.bestFor || "");
    setFormSortOrder(String(it.sortOrder ?? 0));
    setFormPublished(it.isPublished);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;

    const payload = {
      ...(editingId ? { id: editingId } : {}),
      tabKey: formTabKey.trim(),
      tabLabel: formTabLabel.trim() || formTabKey.trim(),
      itemType: formItemType,
      title: formItemType === "table_row" ? (formTitle.trim() || formMetaName.trim()) : formTitle.trim(),
      contentMd: formItemType === "card" ? formContentMd : "",
      meta:
        formItemType === "table_row"
          ? {
              name: formMetaName.trim(),
              temp: formMetaTemp.trim(),
              humanize: formMetaHumanize.trim(),
              desc: formMetaDesc.trim(),
              bestFor: formMetaBestFor.trim(),
            }
          : null,
      sortOrder: Number.isFinite(Number(formSortOrder)) ? Number(formSortOrder) : 0,
      isPublished: formPublished,
    };

    setSaving(true);
    try {
      const res = await fetch("/api/admin/prompt-guide", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        notifyMsg({ text: data.error || "Gagal menyimpan item Prompt Guide.", tone: "error" });
        return;
      }
      setModalOpen(false);
      notifyMsg({
        text: editingId ? "Item Prompt Guide berhasil diperbarui." : "Item Prompt Guide berhasil ditambahkan.",
        tone: "ok",
      });
      await load();
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function handleTogglePublish(it: PromptGuideItem) {
    if (busyId || !perms.update) return;
    setBusyId(it.id);
    try {
      const res = await fetch("/api/admin/prompt-guide", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: it.id,
          tabKey: it.tabKey,
          tabLabel: it.tabLabel,
          itemType: it.itemType,
          title: it.title,
          contentMd: it.contentMd,
          meta: it.meta,
          sortOrder: it.sortOrder,
          isPublished: !it.isPublished,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notifyMsg({ text: data.error || "Gagal memperbarui status publish.", tone: "error" });
        return;
      }
      notifyMsg({
        text: it.isPublished ? `"${it.title}" diubah ke Draft.` : `"${it.title}" dipublikasikan.`,
        tone: "ok",
      });
      await load();
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(it: PromptGuideItem) {
    if (busyId || !perms.delete) return;
    const ok = await confirmAction({
      title: "Hapus Item Panduan?",
      text: `Item "${it.title}" akan dihapus permanen dari MySQL.`,
      confirmText: "Ya, Hapus",
      danger: true,
    });
    if (!ok) return;

    setBusyId(it.id);
    try {
      const res = await fetch(`/api/admin/prompt-guide?id=${encodeURIComponent(it.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        notifyMsg({ text: data.error || "Gagal menghapus item Prompt Guide.", tone: "error" });
        return;
      }
      notifyMsg({ text: `"${it.title}" berhasil dihapus.`, tone: "ok" });
      await load();
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 pb-24 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Dynamic Prompt Guide</h1>
          <p className="mt-1 text-sm text-muted">
            Kelola konten panduan di halaman <code className="font-mono">/prompts</code> dengan format kombinasi ringan: kartu Markdown (plus live preview) dan baris tabel preset terstruktur.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={source === "mysql" ? "good" : "warn"} className="text-[11px]">
            {source === "mysql" ? "Sumber: MySQL" : "Mode Fallback Statis"}
          </Badge>
          <Button type="button" variant="outline" size="sm" disabled={loading || saving} onClick={load}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          {perms.create && (
            <Button type="button" size="sm" disabled={loading || saving} onClick={openCreate}>
              <Plus className="size-4" /> Tambah Item
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari judul, tab, atau isi panduan..."
            className="pl-9 pr-8"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 text-faint hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
        <select
          value={tabFilter}
          onChange={(e) => setTabFilter(e.target.value)}
          className="h-9 rounded-md border border-border bg-bg px-3 text-xs font-medium text-foreground"
        >
          <option value="all">Semua Tab ({items.length})</option>
          {tabOptions.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label} ({t.key})
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2.5">
        {loading ? (
          <div className="rounded-md border border-border bg-surface p-8 text-center text-xs text-muted">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" /> Memuat daftar panduan...
            </span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-md border border-border bg-surface p-8 text-center text-xs text-muted">
            Tidak ada item panduan yang cocok.
          </div>
        ) : (
          filtered.map((it) => {
            const isBusy = busyId === it.id;
            return (
              <div
                key={it.id}
                className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="text-[10px]">
                      {it.tabLabel}
                    </Badge>
                    <Badge tone={it.itemType === "table_row" ? "info" : "muted"} className="text-[10px]">
                      {it.itemType === "table_row" ? "Table Row" : "Card Markdown"}
                    </Badge>
                    <Badge tone={it.isPublished ? "good" : "warn"} className="text-[10px]">
                      {it.isPublished ? "Published" : "Draft"}
                    </Badge>
                    <span className="font-mono text-[11px] text-faint">Urutan: {it.sortOrder}</span>
                  </div>
                  <div className="mt-1 text-sm font-semibold text-foreground">{it.title}</div>
                  {it.itemType === "table_row" && it.meta ? (
                    <div className="mt-1 text-xs text-muted">
                      Temp <code className="font-mono">{it.meta.temp}</code> | {it.meta.humanize} | {it.meta.desc}
                    </div>
                  ) : (
                    <div className="mt-1 line-clamp-2 text-xs text-muted">{it.contentMd}</div>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 self-start sm:self-center">
                  {perms.update && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => handleTogglePublish(it)}
                    >
                      {isBusy ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : it.isPublished ? (
                        <EyeOff className="size-3.5" />
                      ) : (
                        <Eye className="size-3.5" />
                      )}
                      {it.isPublished ? "Draft" : "Publish"}
                    </Button>
                  )}
                  {perms.update && (
                    <Button type="button" size="sm" variant="outline" disabled={isBusy} onClick={() => openEdit(it)}>
                      <Pencil className="size-3.5" /> Edit
                    </Button>
                  )}
                  {perms.delete && (
                    <Button type="button" size="sm" variant="outline" disabled={isBusy} onClick={() => handleDelete(it)}>
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <Modal
        isOpen={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        labelledBy="prompt-guide-modal-title"
        panelClassName="max-w-2xl"
      >
        <form onSubmit={handleSave} className="flex max-h-[82vh] flex-col gap-3 overflow-y-auto pr-1">
          <h2 id="prompt-guide-modal-title" className="text-base font-semibold text-foreground">
            {editingId ? "Edit Item Prompt Guide" : "Tambah Item Prompt Guide"}
          </h2>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Tab Key (slug)</label>
              <Input
                required
                disabled={saving}
                placeholder="tutorial / preset / konsep / api"
                value={formTabKey}
                onChange={(e) => setFormTabKey(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Label Tab</label>
              <Input
                required
                disabled={saving}
                placeholder="Cara Pakai & Customize"
                value={formTabLabel}
                onChange={(e) => setFormTabLabel(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Tipe Konten</label>
              <select
                disabled={saving}
                value={formItemType}
                onChange={(e) => setFormItemType(e.target.value as PromptGuideItemType)}
                className="h-9 w-full rounded-md border border-border bg-bg px-3 text-xs font-medium text-foreground"
              >
                <option value="card">Card (Markdown)</option>
                <option value="table_row">Table Row (Preset)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Urutan (sort_order)</label>
              <Input
                type="number"
                disabled={saving}
                value={formSortOrder}
                onChange={(e) => setFormSortOrder(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-xs text-foreground">
              <input
                type="checkbox"
                disabled={saving}
                checked={formPublished}
                onChange={(e) => setFormPublished(e.target.checked)}
              />
              Published (Tampil di /prompts)
            </label>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Judul Item</label>
            <Input
              required
              disabled={saving}
              placeholder={formItemType === "table_row" ? "Strict Anti-Halusinasi" : "1. Cara Cepat Memakai Template"}
              value={formTitle}
              onChange={(e) => {
                setFormTitle(e.target.value);
                if (formItemType === "table_row" && !editingId && !formMetaName) {
                  setFormMetaName(e.target.value);
                }
              }}
            />
          </div>

          {formItemType === "card" ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-muted">Isi Markdown (bold, italic, list, inline code)</label>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setPreviewMode("edit")}
                    className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium ${
                      previewMode === "edit" ? "bg-foreground text-background" : "border border-border text-muted"
                    }`}
                  >
                    Editor
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode("preview")}
                    className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium ${
                      previewMode === "preview" ? "bg-foreground text-background" : "border border-border text-muted"
                    }`}
                  >
                    Live Preview
                  </button>
                </div>
              </div>
              {previewMode === "edit" ? (
                <textarea
                  rows={8}
                  disabled={saving}
                  value={formContentMd}
                  onChange={(e) => setFormContentMd(e.target.value)}
                  placeholder={"1. Langkah pertama...\n2. Gunakan `presetId` untuk override."}
                  className="w-full rounded-md border border-border bg-bg p-2.5 font-mono text-xs text-foreground"
                />
              ) : (
                <div className="min-h-[140px] rounded-md border border-border bg-bg p-3">
                  <div className="mb-1.5 text-xs font-semibold text-foreground">{formTitle || "Preview Judul"}</div>
                  <MarkdownLite content={formContentMd || "_Belum ada isi Markdown._"} />
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-3 rounded-md border border-border bg-bg p-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-muted">Nama Preset</label>
                <Input
                  required
                  disabled={saving}
                  value={formMetaName}
                  onChange={(e) => setFormMetaName(e.target.value)}
                  placeholder="Gacor & Hemat Token (Recommended)"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Temperature</label>
                <Input
                  disabled={saving}
                  value={formMetaTemp}
                  onChange={(e) => setFormMetaTemp(e.target.value)}
                  placeholder="0.2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Mode Humanize</label>
                <Input
                  disabled={saving}
                  value={formMetaHumanize}
                  onChange={(e) => setFormMetaHumanize(e.target.value)}
                  placeholder="Sanitize / Auto-Rewrite / Off"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-muted">Karakteristik</label>
                <Input
                  disabled={saving}
                  value={formMetaDesc}
                  onChange={(e) => setFormMetaDesc(e.target.value)}
                  placeholder="Guardrails + TOON + H47 balanced + Zod + Anti-Halu."
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-muted">Cocok Untuk</label>
                <Input
                  disabled={saving}
                  value={formMetaBestFor}
                  onChange={(e) => setFormMetaBestFor(e.target.value)}
                  placeholder="Pemakaian harian seimbang antara akurasi & hemat token."
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => setModalOpen(false)}>
              Batal
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              {saving ? "Menyimpan..." : editingId ? "Simpan Perubahan" : "Tambah Item"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
