"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, RotateCcw, Trash2, UserCog } from "@/components/icons";
import type { CvHeader, CvHeaderContact } from "@/lib/cv-studio/html-blocks.mjs";

export function HeaderEditor({
  header,
  isEdited,
  onChange,
  onReset,
}: {
  header: CvHeader;
  isEdited: boolean;
  onChange: (next: CvHeader) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);

  const updateContact = (id: string, patch: Partial<CvHeaderContact>) => {
    onChange({
      ...header,
      contacts: header.contacts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  };

  const addContact = () => {
    const id = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    onChange({
      ...header,
      contacts: [...header.contacts, { id, label: "", href: "" }],
    });
  };

  const removeContact = (id: string) => {
    onChange({
      ...header,
      contacts: header.contacts.filter((c) => c.id !== id),
    });
  };

  const moveContact = (idx: number, by: -1 | 1) => {
    const target = idx + by;
    if (target < 0 || target >= header.contacts.length) return;
    const next = [...header.contacts];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    onChange({ ...header, contacts: next });
  };

  return (
    <section
      aria-label="Header CV"
      className="rounded-md border border-border bg-surface"
    >
      <div className="flex items-center gap-2 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          {open ? (
            <ChevronDown className="size-4 shrink-0 text-muted" />
          ) : (
            <ChevronRight className="size-4 shrink-0 text-muted" />
          )}
          <UserCog className="size-4 shrink-0 text-muted" />
          <span className="truncate text-sm font-semibold text-foreground">Header CV</span>
          <span className="hidden truncate text-xs text-muted sm:inline">
            {header.name || "Nama belum diisi"} · {header.contacts.length} kontak/link
          </span>
        </button>
        {isEdited && (
          <button
            type="button"
            onClick={onReset}
            title="Kembalikan header ke versi awal"
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-medium text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            <RotateCcw className="size-3" />
            Reset
          </button>
        )}
      </div>

      {open && (
        <div className="space-y-4 border-t border-border px-4 py-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block min-w-0">
              <span className="mb-1 block text-[11px] font-medium text-muted">Nama lengkap</span>
              <input
                type="text"
                value={header.name}
                onChange={(e) => onChange({ ...header, name: e.target.value })}
                placeholder="Nama lengkap"
                className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-brand"
              />
            </label>
            <label className="block min-w-0">
              <span className="mb-1 block text-[11px] font-medium text-muted">Headline / Role</span>
              <input
                type="text"
                value={header.title}
                onChange={(e) => onChange({ ...header, title: e.target.value })}
                placeholder="mis. Backend Engineer"
                className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-brand"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted">Kontak & Tautan (label + URL opsional)</span>
              <button
                type="button"
                onClick={addContact}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-surface-hover"
              >
                <Plus className="size-3" />
                Tambah kontak
              </button>
            </div>

            {header.contacts.length === 0 ? (
              <p className="rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted">
                Belum ada item kontak atau link di header.
              </p>
            ) : (
              <div className="space-y-2">
                {header.contacts.map((c, idx) => (
                  <div
                    key={c.id}
                    className="grid grid-cols-1 items-center gap-2 rounded-md border border-border bg-background p-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto]"
                  >
                    <input
                      type="text"
                      value={c.label}
                      onChange={(e) => updateContact(c.id, { label: e.target.value })}
                      placeholder="Label tampil (mis. +62 812... atau Jakarta)"
                      aria-label={`Label kontak ${idx + 1}`}
                      className="h-8 min-w-0 rounded-md border border-border bg-surface px-2 text-xs text-foreground outline-none focus:border-brand"
                    />
                    <input
                      type="text"
                      value={c.href}
                      onChange={(e) => updateContact(c.id, { href: e.target.value })}
                      placeholder="URL opsional (https://wa.me/..., mailto:..., dll)"
                      aria-label={`URL kontak ${idx + 1}`}
                      className="h-8 min-w-0 rounded-md border border-border bg-surface px-2 text-xs text-foreground outline-none focus:border-brand"
                    />
                    <div className="flex shrink-0 items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => moveContact(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Geser ke atas"
                        title="Geser ke atas"
                        className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-surface text-muted transition-colors hover:bg-surface-hover hover:text-foreground disabled:opacity-40"
                      >
                        <ArrowUp className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveContact(idx, 1)}
                        disabled={idx === header.contacts.length - 1}
                        aria-label="Geser ke bawah"
                        title="Geser ke bawah"
                        className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-surface text-muted transition-colors hover:bg-surface-hover hover:text-foreground disabled:opacity-40"
                      >
                        <ArrowDown className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeContact(c.id)}
                        aria-label="Hapus kontak"
                        title="Hapus kontak"
                        className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-surface text-muted transition-colors hover:border-destructive/40 hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="text-[11px] text-faint">
              Kosongkan kolom URL untuk teks biasa seperti lokasi. Gunakan https://, http://, mailto:, atau tel: untuk tautan aktif.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
