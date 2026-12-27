"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, Trash2 } from "@/components/icons";

interface TimezoneItem {
  code: string;
  label: string;
  offsetLabel: string;
  active: boolean;
  isSystem: boolean;
}

export function TimezonesPanel() {
  const [defaultTimezone, setDefaultTimezone] = useState("Asia/Jakarta");
  const [timezones, setTimezones] = useState<TimezoneItem[]>([]);
  const [source, setSource] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/timezones", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || "Gagal memuat timezone.");
      setDefaultTimezone(String(data.defaultTimezone || "Asia/Jakarta"));
      setTimezones(Array.isArray(data.timezones) ? data.timezones : []);
      setSource(String(data.source || ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat timezone.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSetDefault(tz: string) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/timezones", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ defaultTimezone: tz }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || "Gagal menyimpan default timezone.");
      setDefaultTimezone(String(data.defaultTimezone));
      setTimezones(Array.isArray(data.timezones) ? data.timezones : []);
      setNotice(`Default timezone diubah ke ${data.defaultTimezone}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan default timezone.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item: TimezoneItem) {
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/timezones", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: item.code, active: !item.active }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || "Gagal memperbarui status.");
      setTimezones(Array.isArray(data.timezones) ? data.timezones : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui status.");
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/admin/timezones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: newCode, label: newLabel }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || "Gagal menambah timezone.");
      setTimezones(Array.isArray(data.timezones) ? data.timezones : []);
      setNewCode("");
      setNewLabel("");
      setNotice("Timezone baru ditambahkan.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menambah timezone.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(code: string) {
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/admin/timezones?code=${encodeURIComponent(code)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || !data?.success) throw new Error(data?.error || "Gagal menghapus timezone.");
      setTimezones(Array.isArray(data.timezones) ? data.timezones : []);
      setNotice("Timezone dihapus.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus timezone.");
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-medium text-foreground">Timezones</h1>
          <p className="text-xs text-muted">
            Default global untuk seluruh format tanggal/jam dinamis (fallback otomatis mengikuti lokasi browser pengguna bila tersedia).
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

      <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface p-4 text-xs">
        <span className="font-medium text-foreground">Default Global Timezone:</span>
        <select
          value={defaultTimezone}
          disabled={saving || loading}
          onChange={(e) => void handleSetDefault(e.target.value)}
          className="rounded border border-border bg-background px-2.5 py-1.5 font-mono text-foreground"
        >
          {timezones.map((t) => (
            <option key={t.code} value={t.code}>
              {t.code} ({t.offsetLabel})
            </option>
          ))}
        </select>
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-1 gap-2 rounded-md border border-border bg-surface p-4 text-xs md:grid-cols-3">
        <input
          type="text"
          required
          placeholder="IANA Code (mis. Asia/Tokyo)"
          value={newCode}
          onChange={(e) => setNewCode(e.target.value)}
          className="rounded border border-border bg-background px-2.5 py-1.5 font-mono text-foreground"
        />
        <input
          type="text"
          placeholder="Label (mis. JST — Tokyo)"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          className="rounded border border-border bg-background px-2.5 py-1.5 text-foreground"
        />
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center justify-center gap-1.5 rounded border border-border bg-foreground px-3 py-1.5 font-medium text-background disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          Tambah Timezone
        </button>
      </form>

      <div className="overflow-x-auto rounded-md border border-border bg-surface">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-surface-hover text-faint">
            <tr>
              <th className="px-3 py-2 font-medium">IANA Code</th>
              <th className="px-3 py-2 font-medium">Label</th>
              <th className="px-3 py-2 font-medium">Offset</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted">
                  Memuat...
                </td>
              </tr>
            ) : (
              timezones.map((t) => (
                <tr key={t.code} className="hover:bg-surface-hover">
                  <td className="px-3 py-2 font-mono text-foreground">
                    {t.code}
                    {t.code === defaultTimezone && (
                      <span className="ml-2 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-muted">
                        default
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-muted">{t.label}</td>
                  <td className="px-3 py-2 font-mono text-muted">{t.offsetLabel}</td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleActive(t)}
                      className="rounded border border-border px-2 py-0.5 text-[11px] text-muted hover:bg-background"
                    >
                      {t.active ? "Aktif" : "Nonaktif"}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      disabled={t.isSystem || t.code === defaultTimezone}
                      title={
                        t.isSystem
                          ? "Timezone bawaan sistem tidak bisa dihapus"
                          : t.code === defaultTimezone
                            ? "Sedang dipakai sebagai default global"
                            : `Hapus ${t.code}`
                      }
                      onClick={() => void handleDelete(t.code)}
                      className="rounded p-1 text-destructive hover:bg-destructive-soft disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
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
