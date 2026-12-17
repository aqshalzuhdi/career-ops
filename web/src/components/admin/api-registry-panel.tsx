"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, Loader2, Pencil, Power, RefreshCw, RotateCcw, Search, Shield, X } from "lucide-react";
import { confirmAction, notifyMsg } from "@/lib/swal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";

type EndpointSetting = {
  endpointKey: string;
  enabled: boolean;
  allowTokenAccess: boolean;
  showInDocs: boolean;
  deprecated: boolean;
  deprecationMessage: string | null;
  sunsetAt: string | null;
  successorPath: string | null;
  customSummary: string | null;
  customDescription: string | null;
  customRequestBody: Record<string, unknown> | null;
  customResponses: Record<string, unknown> | null;
  updatedBy: string | null;
  updatedAt: number;
};

type RegistryItem = {
  endpointKey: string;
  method: string;
  path: string;
  originalTag: string;
  permission: string | null;
  isProtected: boolean;
  isSunsetPassed: boolean;
  defaultSummary: string;
  defaultDescription: string;
  defaultDeprecated: boolean;
  defaultRequestBody: Record<string, unknown> | null;
  defaultResponses: Record<string, unknown> | null;
  setting: EndpointSetting;
};

function toDatetimeLocal(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatJson(value: Record<string, unknown> | null): string {
  if (!value) return "";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return "";
  }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

function resolveOverrideText(raw: string, fallback: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed === fallback.trim()) return null;
  return trimmed;
}

function resolveOverrideJson(
  raw: string,
  fallback: Record<string, unknown> | null,
  fieldLabel: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: `${fieldLabel}: Format JSON tidak valid.` };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: `${fieldLabel}: JSON override harus berupa objek.` };
  }
  if (fallback && canonicalJson(parsed) === canonicalJson(fallback)) {
    return { ok: true, value: null };
  }
  return { ok: true, value: trimmed };
}

function isJsonOverridden(raw: string, fallback: Record<string, unknown> | null): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (!fallback) return true;
  try {
    return canonicalJson(JSON.parse(trimmed)) !== canonicalJson(fallback);
  } catch {
    return true;
  }
}

export function ApiRegistryPanel() {
  const [items, setItems] = useState<RegistryItem[]>([]);
  const [unavailableAcls, setUnavailableAcls] = useState<string[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [quickBusyKey, setQuickBusyKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "deprecated" | "disabled" | "hidden" | "no_token">("all");
  const [editing, setEditing] = useState<RegistryItem | null>(null);

  const [formEnabled, setFormEnabled] = useState(true);
  const [formAllowToken, setFormAllowToken] = useState(true);
  const [formShowDocs, setFormShowDocs] = useState(true);
  const [formDeprecated, setFormDeprecated] = useState(false);
  const [formDepMsg, setFormDepMsg] = useState("");
  const [formSunset, setFormSunset] = useState("");
  const [formSuccessor, setFormSuccessor] = useState("");
  const [formSummary, setFormSummary] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formReqBody, setFormReqBody] = useState("");
  const [formResponses, setFormResponses] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/api-registry");
      const data = await res.json();
      if (!res.ok) {
        notifyMsg({ text: data.error || "Gagal memuat API Registry.", tone: "error" });
        return;
      }
      setItems(Array.isArray(data.endpoints) ? data.endpoints : []);
      setUnavailableAcls(Array.isArray(data.unavailableTokenAcls) ? data.unavailableTokenAcls : []);
      setCanEdit(Boolean(data.canEdit));
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (filterMode === "deprecated" && !it.setting.deprecated && !it.isSunsetPassed) return false;
      if (filterMode === "disabled" && it.setting.enabled && !it.isSunsetPassed) return false;
      if (filterMode === "hidden" && it.setting.showInDocs) return false;
      if (filterMode === "no_token" && it.setting.allowTokenAccess) return false;
      if (!q) return true;
      return (
        it.path.toLowerCase().includes(q) ||
        it.method.toLowerCase().includes(q) ||
        it.originalTag.toLowerCase().includes(q) ||
        String(it.permission || "").toLowerCase().includes(q) ||
        (it.setting.customSummary || it.defaultSummary).toLowerCase().includes(q)
      );
    });
  }, [items, query, filterMode]);

  function openEditor(it: RegistryItem) {
    setEditing(it);
    setFormEnabled(it.setting.enabled);
    setFormAllowToken(it.setting.allowTokenAccess);
    setFormShowDocs(it.setting.showInDocs);
    setFormDeprecated(it.setting.deprecated);
    setFormDepMsg(it.setting.deprecationMessage || "");
    setFormSunset(toDatetimeLocal(it.setting.sunsetAt));
    setFormSuccessor(it.setting.successorPath || "");
    setFormSummary(it.setting.customSummary ?? it.defaultSummary ?? "");
    setFormDesc(it.setting.customDescription ?? it.defaultDescription ?? "");
    setFormReqBody(formatJson(it.setting.customRequestBody ?? it.defaultRequestBody));
    setFormResponses(formatJson(it.setting.customResponses ?? it.defaultResponses));
  }

  async function submitPatchWithPreview(
    payload: Record<string, unknown>,
    successMessage: string,
    closeModalOnSuccess: boolean,
  ): Promise<boolean> {
    const prevRes = await fetch("/api/admin/api-registry?preview=1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const prevData = await prevRes.json();
    if (!prevRes.ok) {
      notifyMsg({ text: prevData.error || "Validasi konfigurasi gagal.", tone: "error" });
      return false;
    }

    if (
      Array.isArray(prevData.newlyUnavailableAcls) &&
      prevData.newlyUnavailableAcls.length > 0 &&
      Number(prevData.affectedTokensCount) > 0
    ) {
      const ok = await confirmAction({
        title: "Cabut ACL dari Token Lama?",
        text: `ACL (${prevData.newlyUnavailableAcls.join(", ")}) tidak lagi memiliki endpoint aktif untuk token. ${prevData.affectedTokensCount} token user akan dibersihkan secara background (RBAC tidak berubah).`,
        confirmText: "Ya, Simpan & Bersihkan",
        danger: true,
      });
      if (!ok) return false;
    }

    const res = await fetch("/api/admin/api-registry", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      notifyMsg({ text: data.error || "Gagal menyimpan konfigurasi endpoint.", tone: "error" });
      return false;
    }
    if (closeModalOnSuccess) setEditing(null);
    notifyMsg({
      text: data.cleanupQueued
        ? `Disimpan. Cleanup ACL untuk ${data.affectedTokensCount} token diantrekan di background.`
        : successMessage,
      tone: "ok",
    });
    await load();
    return true;
  }

  async function handleQuickToggle(it: RegistryItem, patch: { enabled?: boolean; showInDocs?: boolean }) {
    if (quickBusyKey || saving) return;
    if (patch.enabled !== undefined && it.isProtected) return;

    const busyAction = patch.enabled !== undefined ? `${it.endpointKey}:enabled` : `${it.endpointKey}:docs`;
    const payload: Record<string, unknown> = {
      endpointKey: it.endpointKey,
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      ...(patch.showInDocs !== undefined ? { showInDocs: patch.showInDocs } : {}),
    };
    const msg =
      patch.enabled !== undefined
        ? patch.enabled
          ? `Endpoint ${it.path} diaktifkan.`
          : `Endpoint ${it.path} dinonaktifkan (410 Gone).`
        : patch.showInDocs
          ? `Endpoint ${it.path} ditampilkan di API Docs.`
          : `Endpoint ${it.path} disembunyikan dari API Docs.`;

    setQuickBusyKey(busyAction);
    try {
      await submitPatchWithPreview(payload, msg, false);
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setQuickBusyKey(null);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || saving || quickBusyKey) return;

    const reqBodyResolved = resolveOverrideJson(formReqBody, editing.defaultRequestBody, "Request Body JSON");
    if (!reqBodyResolved.ok) {
      notifyMsg({ text: reqBodyResolved.error, tone: "error" });
      return;
    }
    const respResolved = resolveOverrideJson(formResponses, editing.defaultResponses, "Response JSON");
    if (!respResolved.ok) {
      notifyMsg({ text: respResolved.error, tone: "error" });
      return;
    }

    const payload = {
      endpointKey: editing.endpointKey,
      enabled: editing.isProtected ? true : formEnabled,
      allowTokenAccess: editing.isProtected ? true : formAllowToken,
      showInDocs: formShowDocs,
      deprecated: formDeprecated,
      deprecationMessage: formDepMsg.trim() || null,
      sunsetAt: formSunset ? new Date(formSunset).toISOString() : null,
      successorPath: formSuccessor.trim() || null,
      customSummary: resolveOverrideText(formSummary, editing.defaultSummary),
      customDescription: resolveOverrideText(formDesc, editing.defaultDescription),
      customRequestBody: reqBodyResolved.value,
      customResponses: respResolved.value,
    };

    setSaving(true);
    try {
      await submitPatchWithPreview(payload, "Konfigurasi endpoint API berhasil disimpan.", true);
    } catch {
      notifyMsg({ text: "Gagal terhubung ke server.", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  const summaryOverridden = editing ? formSummary.trim() !== editing.defaultSummary.trim() && formSummary.trim() !== "" : false;
  const descOverridden = editing ? formDesc.trim() !== editing.defaultDescription.trim() && formDesc.trim() !== "" : false;
  const reqBodyOverridden = editing ? isJsonOverridden(formReqBody, editing.defaultRequestBody) : false;
  const responsesOverridden = editing ? isJsonOverridden(formResponses, editing.defaultResponses) : false;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 pb-24 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">API Registry & Lifecycle</h1>
          <p className="mt-1 text-sm text-muted">
            Kontrol status aktif endpoint, akses Bearer token, visibilitas di API Docs, status Deprecated/Sunset (`410 Gone`), serta override deskripsi, Request Body, dan Response JSON tanpa rebuild.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={loading || saving || Boolean(quickBusyKey)} onClick={load}>
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </div>

      {unavailableAcls.length > 0 && (
        <div className="rounded-md border border-warning-border bg-warning-soft/40 p-3 text-xs text-foreground">
          <span className="font-semibold text-warning">ACL nonaktif di API & Token ({unavailableAcls.length}):</span>{" "}
          <span className="font-mono text-muted">{unavailableAcls.join(", ")}</span>
        </div>
      )}

      <div className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari path, method, tag, atau ACL..."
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
          value={filterMode}
          onChange={(e) => setFilterMode(e.target.value as typeof filterMode)}
          className="h-9 rounded-md border border-border bg-bg px-3 text-xs font-medium text-foreground"
        >
          <option value="all">Semua ({items.length})</option>
          <option value="deprecated">Deprecated / Sunset</option>
          <option value="disabled">Nonaktif</option>
          <option value="no_token">Tanpa Akses Token</option>
          <option value="hidden">Tersembunyi dari Docs</option>
        </select>
      </div>

      <div className="space-y-2.5">
        {loading ? (
          <div className="rounded-md border border-border bg-surface p-8 text-center text-xs text-muted">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="size-4 animate-spin" /> Memuat daftar endpoint...
            </span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-md border border-border bg-surface p-8 text-center text-xs text-muted">
            Tidak ada endpoint yang cocok.
          </div>
        ) : (
          filtered.map((it) => {
            const busyEnable = quickBusyKey === `${it.endpointKey}:enabled`;
            const busyDocs = quickBusyKey === `${it.endpointKey}:docs`;
            const rowBusy = Boolean(quickBusyKey) || saving;

            return (
              <div
                key={it.endpointKey}
                className="flex flex-col gap-3 rounded-md border border-border bg-surface p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className="w-16 justify-center font-mono text-[10px]">
                      {it.method}
                    </Badge>
                    <span className={`break-all font-mono text-xs font-semibold ${it.setting.deprecated ? "text-muted line-through" : "text-foreground"}`}>
                      {it.path}
                    </span>
                    {it.isProtected && (
                      <Badge tone="info" className="text-[10px]">
                        <Shield className="size-3" /> Core
                      </Badge>
                    )}
                    {!it.setting.enabled || it.isSunsetPassed ? (
                      <Badge tone="bad" className="text-[10px]">
                        {it.isSunsetPassed ? "Sunset (410)" : "Nonaktif (410)"}
                      </Badge>
                    ) : (
                      <Badge tone="good" className="text-[10px]">Aktif</Badge>
                    )}
                    {it.setting.deprecated && (
                      <Badge tone="warn" className="text-[10px]">Deprecated</Badge>
                    )}
                    {!it.setting.allowTokenAccess && (
                      <Badge tone="muted" className="text-[10px]">Session Only</Badge>
                    )}
                    {!it.setting.showInDocs && (
                      <Badge tone="muted" className="text-[10px]">Hidden Docs</Badge>
                    )}
                  </div>
                  <div className="mt-1 text-xs text-muted">
                    {it.setting.customSummary || it.defaultSummary}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-faint">
                    <span>Grup: {it.originalTag}</span>
                    <span>ACL: <code className="font-mono">{it.permission || "public"}</code></span>
                    {it.setting.sunsetAt && <span>Sunset: {new Date(it.setting.sunsetAt).toLocaleString("id-ID")}</span>}
                  </div>
                </div>
                {canEdit && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-start sm:self-center">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={it.isProtected || rowBusy}
                      title={
                        it.isProtected
                          ? "Endpoint inti tidak dapat dinonaktifkan"
                          : it.setting.enabled
                            ? "Nonaktifkan endpoint (410 Gone)"
                            : "Aktifkan kembali endpoint"
                      }
                      onClick={() => handleQuickToggle(it, { enabled: !it.setting.enabled })}
                    >
                      {busyEnable ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Power className={`size-3.5 ${it.setting.enabled ? "text-success" : "text-destructive"}`} />
                      )}
                      {it.setting.enabled ? "Disable" : "Enable"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={rowBusy}
                      title={it.setting.showInDocs ? "Sembunyikan dari API Docs" : "Tampilkan di API Docs"}
                      onClick={() => handleQuickToggle(it, { showInDocs: !it.setting.showInDocs })}
                    >
                      {busyDocs ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : it.setting.showInDocs ? (
                        <EyeOff className="size-3.5" />
                      ) : (
                        <Eye className="size-3.5" />
                      )}
                      {it.setting.showInDocs ? "Sembunyikan Docs" : "Tampil Docs"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={rowBusy}
                      onClick={() => openEditor(it)}
                    >
                      <Pencil className="size-3.5" /> Atur
                    </Button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <Modal
        isOpen={Boolean(editing)}
        onClose={() => !saving && setEditing(null)}
        labelledBy="api-registry-edit-title"
        panelClassName="max-w-2xl"
      >
        {editing && (
          <form onSubmit={handleSave} className="flex max-h-[80vh] flex-col gap-3 overflow-y-auto pr-1">
            <div>
              <h2 id="api-registry-edit-title" className="text-base font-semibold text-foreground">
                Atur Endpoint: <code className="font-mono text-sm">{editing.endpointKey}</code>
              </h2>
              {editing.isProtected && (
                <p className="mt-0.5 text-xs text-warning">
                  Endpoint inti sistem terkunci agar selalu aktif dan dapat diakses.
                </p>
              )}
            </div>

            <div className="grid gap-2 rounded-md border border-border bg-bg p-3 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  disabled={editing.isProtected || saving}
                  checked={formEnabled}
                  onChange={(e) => setFormEnabled(e.target.checked)}
                />
                Endpoint Aktif (jika mati: 410 Gone)
              </label>
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  disabled={editing.isProtected || saving}
                  checked={formAllowToken}
                  onChange={(e) => setFormAllowToken(e.target.checked)}
                />
                Izinkan Akses via API Token
              </label>
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  disabled={saving}
                  checked={formShowDocs}
                  onChange={(e) => setFormShowDocs(e.target.checked)}
                />
                Tampilkan di API Docs
              </label>
              <label className="flex items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  disabled={saving}
                  checked={formDeprecated}
                  onChange={(e) => setFormDeprecated(e.target.checked)}
                />
                Tandai Deprecated (pindah ke atas)
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Tanggal Sunset (Auto 410 Gone)</label>
                <Input
                  type="datetime-local"
                  disabled={saving}
                  value={formSunset}
                  onChange={(e) => setFormSunset(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">Endpoint Pengganti (Successor Path)</label>
                <Input
                  type="text"
                  disabled={saving}
                  placeholder="/api/v2/tailored-cv"
                  value={formSuccessor}
                  onChange={(e) => setFormSuccessor(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Pesan Deprecation / Migrasi</label>
              <Input
                type="text"
                disabled={saving}
                placeholder="Gunakan POST /api/v2/tailored-cv sebelum tanggal sunset."
                value={formDepMsg}
                onChange={(e) => setFormDepMsg(e.target.value)}
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-medium text-muted">
                  <span>Override Summary</span>
                  <Badge tone={summaryOverridden ? "warn" : "muted"} className="text-[10px]">
                    {summaryOverridden ? "Custom" : "Default"}
                  </Badge>
                </label>
                <button
                  type="button"
                  disabled={saving || !summaryOverridden}
                  onClick={() => setFormSummary(editing.defaultSummary)}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCcw className="size-3" /> Reset ke Default
                </button>
              </div>
              <Input
                type="text"
                disabled={saving}
                value={formSummary}
                onChange={(e) => setFormSummary(e.target.value)}
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-medium text-muted">
                  <span>Override Deskripsi</span>
                  <Badge tone={descOverridden ? "warn" : "muted"} className="text-[10px]">
                    {descOverridden ? "Custom" : "Default"}
                  </Badge>
                </label>
                <button
                  type="button"
                  disabled={saving || !descOverridden}
                  onClick={() => setFormDesc(editing.defaultDescription)}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCcw className="size-3" /> Reset ke Default
                </button>
              </div>
              <textarea
                rows={3}
                disabled={saving}
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                className="w-full rounded-md border border-border bg-bg p-2.5 text-xs text-foreground"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-medium text-muted">
                  <span>Override Request Body JSON (application/json)</span>
                  <Badge tone={reqBodyOverridden ? "warn" : "muted"} className="text-[10px]">
                    {reqBodyOverridden ? "Custom" : "Default"}
                  </Badge>
                </label>
                <button
                  type="button"
                  disabled={saving || !reqBodyOverridden}
                  onClick={() => setFormReqBody(formatJson(editing.defaultRequestBody))}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCcw className="size-3" /> Reset ke Default
                </button>
              </div>
              <textarea
                rows={6}
                disabled={saving}
                placeholder='{ "example": { "referenceCv": "..." } }'
                value={formReqBody}
                onChange={(e) => setFormReqBody(e.target.value)}
                className="w-full rounded-md border border-border bg-bg p-2.5 font-mono text-[11px] text-foreground"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-medium text-muted">
                  <span>Override Response JSON per status code</span>
                  <Badge tone={responsesOverridden ? "warn" : "muted"} className="text-[10px]">
                    {responsesOverridden ? "Custom" : "Default"}
                  </Badge>
                </label>
                <button
                  type="button"
                  disabled={saving || !responsesOverridden}
                  onClick={() => setFormResponses(formatJson(editing.defaultResponses))}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <RotateCcw className="size-3" /> Reset ke Default
                </button>
              </div>
              <textarea
                rows={6}
                disabled={saving}
                placeholder='{ "200": { "ok": true, "message": "Contoh custom" } }'
                value={formResponses}
                onChange={(e) => setFormResponses(e.target.value)}
                className="w-full rounded-md border border-border bg-bg p-2.5 font-mono text-[11px] text-foreground"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => setEditing(null)}>
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={saving}>
                {saving && <Loader2 className="size-3.5 animate-spin" />}
                {saving ? "Menyimpan..." : "Simpan Pengaturan"}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
