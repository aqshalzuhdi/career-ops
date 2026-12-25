"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  X,
} from "@/components/icons";
import type { ScheduledJobWebhookTransform, WebhookHeadingRule } from "@/lib/scheduled-jobs";

type ProfileItem = {
  id: string;
  name: string;
  callbackUrl: string;
  hasCallbackToken: boolean;
  deliveryMode: "per_run" | "per_job";
  matchPolicy: "new_only" | "all_matches";
  notifyOnEmpty: boolean;
  moduleTags: string[];
  transform?: ScheduledJobWebhookTransform;
  updatedAt: string;
};

const MODULE_TAG_OPTIONS = [
  { id: "scheduled_scans", label: "Scheduled Scans" },
  { id: "portal_extraction", label: "Portal Extraction" },
  { id: "automation_error", label: "Automation Error" },
  { id: "general", label: "General (Semua Modul)" },
] as const;

const DEFAULT_HEADINGS: WebhookHeadingRule[] = [
  {
    sectionType: "responsibilities",
    title: "Deskripsi Pekerjaan",
    aliases: ["Jobdesk", "Deskripsi Pekerjaan", "Tanggung Jawab", "Responsibilities", "Tugas"],
  },
  {
    sectionType: "requirements",
    title: "Kualifikasi",
    aliases: ["Kualifikasi", "Persyaratan", "Requirements", "Qualifications", "Syarat"],
  },
  {
    sectionType: "benefits",
    title: "Benefit",
    aliases: ["Benefit", "Fasilitas", "Benefits", "Keuntungan"],
  },
  {
    sectionType: "placement",
    title: "Penempatan",
    aliases: ["Penempatan", "Lokasi Kerja", "Placement", "Work Location"],
  },
  {
    sectionType: "how_to_apply",
    title: "Cara melamar",
    aliases: ["Cara Melamar", "How to Apply"],
  },
];

const DEFAULT_BULLETS = ["•", "\n- ", "\n* ", "\n· "];

const DEFAULT_MOCK_JOB = {
  company: "SEDJAYA COFFEE",
  title: "Barista",
  url: [
    "mailto:lifeatsedjaya@gmail.com",
    "https://www.instagram.com/lokerpasuruan.id/p/Dg_6xHZIFtx/",
  ],
  location: "Pasuruan",
  description:
    "Kualifikasi • Pria/Wanita usia min. 18 tahun • Freshgraduate • Disiplin dan komunikatif Penempatan • PASURUAN • SEDJAYA COFFEE Cara melamar Send your CV to: lifeatsedjaya@gmail.com",
  postedAt: "16 Des 2026",
  _custom: {
    category: "Kuliner",
    logo: "https://example.com/logo.png",
  },
};

export function WebhookProfilesManager() {
  const [profiles, setProfiles] = useState<ProfileItem[]>([]);
  const [filterTag, setFilterTag] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [whPerms, setWhPerms] = useState({ create: false, update: false, delete: false });

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.user) return;
        const perms: string[] = Array.isArray(data.user.permissions) ? data.user.permissions : [];
        const isAll = data.user.role === "admin" || perms.includes("*");
        setWhPerms({
          create: isAll || perms.includes("setup.webhook_profiles.create"),
          update: isAll || perms.includes("setup.webhook_profiles.update"),
          delete: isAll || perms.includes("setup.webhook_profiles.delete"),
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Modal state for Create / Edit
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [callbackUrl, setCallbackUrl] = useState("");
  const [callbackToken, setCallbackToken] = useState("");
  const [hasCallbackToken, setHasCallbackToken] = useState(false);
  const [clearCallbackToken, setClearCallbackToken] = useState(false);
  const [deliveryMode, setDeliveryMode] = useState<"per_run" | "per_job">("per_run");
  const [matchPolicy, setMatchPolicy] = useState<"new_only" | "all_matches">("new_only");
  const [notifyOnEmpty, setNotifyOnEmpty] = useState(false);
  const [moduleTags, setModuleTags] = useState<string[]>(["scheduled_scans"]);
  const [customTag, setCustomTag] = useState("");
  const [mode, setMode] = useState<"strict_heading" | "single_description" | "off">("strict_heading");
  const [bulletsText, setBulletsText] = useState(DEFAULT_BULLETS.join(", "));
  const [splitUrlArray, setSplitUrlArray] = useState(true);
  const [mapCustomCategory, setMapCustomCategory] = useState(true);
  const [headingsText, setHeadingsText] = useState(JSON.stringify(DEFAULT_HEADINGS, null, 2));
  const [renamesText, setRenamesText] = useState("{}");
  const [staticFieldsText, setStaticFieldsText] = useState("{}");
  const [nestedMappingsText, setNestedMappingsText] = useState("{}");
  const [fieldTypesText, setFieldTypesText] = useState("{}");
  const [includeFieldsText, setIncludeFieldsText] = useState("");
  const [sectionSchemaText, setSectionSchemaText] = useState("{}");
  const [mockJobText, setMockJobText] = useState(() => JSON.stringify(DEFAULT_MOCK_JOB, null, 2));
  const [previewOutput, setPreviewOutput] = useState<string | null>(null);
  const [previewMeta, setPreviewMeta] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; status?: number; text: string; responseBody?: string } | null>(null);
  function formatResponseBody(raw: string): string {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return "";
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      return trimmed;
    }
  }

  async function fetchProfiles(tag = filterTag) {
    setLoading(true);
    setError(null);
    try {
      const qs = tag && tag !== "all" ? `?scope=${encodeURIComponent(tag)}` : "";
      const res = await fetch(`/api/webhook-profiles${qs}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Gagal memuat Webhook Profiles.");
        return;
      }
      setProfiles(Array.isArray(data?.profiles) ? data.profiles : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat Webhook Profiles.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchProfiles(filterTag);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterTag]);

  function openCreate() {
    setEditingId(null);
    setName("");
    setCallbackUrl("");
    setCallbackToken("");
    setHasCallbackToken(false);
    setClearCallbackToken(false);
    setDeliveryMode("per_run");
    setMatchPolicy("new_only");
    setNotifyOnEmpty(false);
    setModuleTags(["scheduled_scans"]);
    setCustomTag("");
    setMode("strict_heading");
    setBulletsText(DEFAULT_BULLETS.join(", "));
    setSplitUrlArray(true);
    setMapCustomCategory(true);
    setHeadingsText(JSON.stringify(DEFAULT_HEADINGS, null, 2));
    setRenamesText("{}");
    setStaticFieldsText("{}");
    setNestedMappingsText("{}");
    setFieldTypesText("{}");
    setIncludeFieldsText("");
    setSectionSchemaText("{}");
    setPreviewOutput(null);
    setPreviewMeta(null);
    setFormError(null);
    setTestResult(null);
    setModalOpen(true);
  }

  function openEdit(p: ProfileItem) {
    setEditingId(p.id);
    setName(p.name);
    setCallbackUrl(p.callbackUrl);
    setCallbackToken("");
    setHasCallbackToken(p.hasCallbackToken);
    setClearCallbackToken(false);
    setDeliveryMode(p.deliveryMode);
    setMatchPolicy(p.matchPolicy);
    setNotifyOnEmpty(p.notifyOnEmpty);
    setModuleTags(Array.isArray(p.moduleTags) && p.moduleTags.length > 0 ? p.moduleTags : ["scheduled_scans"]);
    setCustomTag("");
    setMode(p.transform?.normalizer?.mode || "strict_heading");
    setBulletsText((p.transform?.normalizer?.bulletDelimiters ?? DEFAULT_BULLETS).join(", "));
    setSplitUrlArray(p.transform?.mapper?.splitUrlArray !== false);
    setMapCustomCategory(p.transform?.mapper?.mapCustomCategory !== false);
    setHeadingsText(JSON.stringify(p.transform?.normalizer?.headings ?? DEFAULT_HEADINGS, null, 2));
    setRenamesText(JSON.stringify(p.transform?.mapper?.fieldRenames ?? {}, null, 2));
    setStaticFieldsText(JSON.stringify(p.transform?.mapper?.staticFields ?? {}, null, 2));
    setNestedMappingsText(JSON.stringify(p.transform?.mapper?.nestedMappings ?? {}, null, 2));
    setFieldTypesText(JSON.stringify(p.transform?.mapper?.fieldTypes ?? {}, null, 2));
    setIncludeFieldsText((p.transform?.mapper?.includeFields ?? []).join(", "));
    setSectionSchemaText(JSON.stringify(p.transform?.mapper?.sectionSchema ?? {}, null, 2));
    setPreviewOutput(null);
    setPreviewMeta(null);
    setFormError(null);
    setTestResult(null);
    setModalOpen(true);
  }

  function toggleTag(tag: string) {
    setModuleTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  }

  function addCustomTag() {
    const clean = customTag.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "_");
    if (!clean || clean.length < 2) return;
    if (!moduleTags.includes(clean)) setModuleTags((prev) => [...prev, clean]);
    setCustomTag("");
  }

  function buildTransformFromForm() {
    const h = JSON.parse(headingsText);
    if (!Array.isArray(h)) throw new Error("Heading Rules harus berupa JSON array.");
    const r = JSON.parse(renamesText);
    if (!r || typeof r !== "object" || Array.isArray(r)) throw new Error("Field Renames harus berupa JSON object.");
    const s = JSON.parse(staticFieldsText);
    if (!s || typeof s !== "object" || Array.isArray(s)) throw new Error("Static Fields harus berupa JSON object.");
    const nm = JSON.parse(nestedMappingsText);
    if (!nm || typeof nm !== "object" || Array.isArray(nm)) throw new Error("Nested Mappings harus berupa JSON object.");
    const ft = JSON.parse(fieldTypesText);
    if (!ft || typeof ft !== "object" || Array.isArray(ft)) throw new Error("Field Type Rules harus berupa JSON object.");
    const ss = JSON.parse(sectionSchemaText);
    if (!ss || typeof ss !== "object" || Array.isArray(ss)) throw new Error("Section Output Keys harus berupa JSON object.");
    const inc = includeFieldsText.split(",").map((v) => v.trim()).filter(Boolean);
    return {
      normalizer: {
        mode,
        bulletDelimiters: bulletsText.split(",").map((v) => v.trim()).filter(Boolean),
        headings: h,
      },
      mapper: {
        splitUrlArray,
        mapCustomCategory,
        ...(Object.keys(nm).length > 0 ? { nestedMappings: nm } : {}),
        ...(Object.keys(ft).length > 0 ? { fieldTypes: ft } : {}),
        ...(Object.keys(ss).length > 0 ? { sectionSchema: ss } : {}),
        ...(inc.length > 0 ? { includeFields: inc } : {}),
        fieldRenames: r,
        staticFields: s,
      },
    };
  }

  async function handlePreviewOrMockTest(sendTest: boolean) {
    setFormError(null);
    setTestResult(null);
    let sampleJob: Record<string, unknown>;
    let transform: ReturnType<typeof buildTransformFromForm>;
    try {
      const parsedMock = JSON.parse(mockJobText);
      if (!parsedMock || typeof parsedMock !== "object" || Array.isArray(parsedMock)) {
        throw new Error("Mock Job JSON harus berupa object.");
      }
      sampleJob = parsedMock;
      transform = buildTransformFromForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Format JSON tidak valid.");
      return;
    }

    setPreviewing(true);
    try {
      const res = await fetch("/api/webhook-profiles/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sampleJob,
          transform,
          sendTest,
          callbackUrl: callbackUrl.trim() || undefined,
          callbackToken: callbackToken.trim() || undefined,
          profileId: editingId || undefined,
        }),
      });
      const data = await res.json();
      if (data?.transformedPayload) {
        setPreviewOutput(JSON.stringify(data.transformedPayload, null, 2));
        setPreviewMeta(`sections: ${data.sectionsCount ?? 0} · items: ${data.itemsCount ?? 0}`);
      }
      if (sendTest) {
        const formattedBody = formatResponseBody(String(data?.preview || ""));
        if (!res.ok || !data?.ok) {
          setTestResult({
            ok: false,
            status: data?.status ?? res.status,
            text: data?.error || `Mock test gagal (HTTP ${data?.status ?? res.status})`,
            ...(formattedBody ? { responseBody: formattedBody } : {}),
          });
        } else {
          setTestResult({
            ok: true,
            status: data?.status ?? 200,
            text: `Mock payload terkirim (HTTP ${data?.status ?? 200})`,
            ...(formattedBody ? { responseBody: formattedBody } : {}),
          });
        }
      } else if (!res.ok) {
        setFormError(data?.error || "Gagal membuat preview output.");
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Gagal memanggil endpoint preview.");
    } finally {
      setPreviewing(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    let transform: ReturnType<typeof buildTransformFromForm>;
    try {
      transform = buildTransformFromForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Format JSON tidak valid.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        callbackUrl: callbackUrl.trim(),
        ...(callbackToken.trim() ? { callbackToken: callbackToken.trim() } : {}),
        ...(clearCallbackToken ? { clearCallbackToken: true } : {}),
        deliveryMode,
        matchPolicy,
        notifyOnEmpty,
        moduleTags: moduleTags.length > 0 ? moduleTags : ["scheduled_scans"],
        transform,
      };

      const url = editingId
        ? `/api/webhook-profiles/${encodeURIComponent(editingId)}`
        : "/api/webhook-profiles";
      const res = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data?.error || "Gagal menyimpan profil webhook.");
        return;
      }
      setModalOpen(false);
      await fetchProfiles(filterTag);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Gagal menyimpan profil webhook.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string, profileName: string) {
    if (!window.confirm(`Hapus profil webhook "${profileName}"?`)) return;
    try {
      const res = await fetch(`/api/webhook-profiles/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) await fetchProfiles(filterTag);
    } catch {
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/scheduled-jobs/webhook-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callbackUrl: callbackUrl.trim(),
          callbackToken: callbackToken.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setTestResult({ ok: false, text: data?.error || `HTTP ${data?.statusCode ?? res.status}` });
      } else {
        setTestResult({ ok: true, text: `Delivered (HTTP ${data?.statusCode ?? 200}).` });
      }
    } catch (err) {
      setTestResult({ ok: false, text: err instanceof Error ? err.message : "Gagal mengirim test." });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Webhook Profiles</h1>
          <p className="text-xs text-muted">
            Master data webhook reusable dengan tag modul, enkripsi token, dan aturan normalizer payload.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchProfiles(filterTag)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs text-foreground hover:bg-surface-hover"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          {whPerms.create && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground hover:bg-brand-200"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Profil
            </button>
          )}
        </div>
      </div>

      {/* Module Tag Filter */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setFilterTag("all")}
          className={`rounded-md border px-2.5 py-1 text-xs ${
            filterTag === "all"
              ? "border-foreground bg-foreground text-background"
              : "border-border bg-surface text-muted hover:text-foreground"
          }`}
        >
          Semua Modul
        </button>
        {MODULE_TAG_OPTIONS.map((tag) => (
          <button
            key={tag.id}
            type="button"
            onClick={() => setFilterTag(tag.id)}
            className={`rounded-md border px-2.5 py-1 text-xs ${
              filterTag === tag.id
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-surface text-muted hover:text-foreground"
            }`}
          >
            {tag.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-md border border-destructive-border bg-destructive-soft p-3 text-xs text-destructive">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 rounded-md border border-border bg-surface p-6 text-xs text-muted">
          <Loader2 className="h-4 w-4 animate-spin" />
          Memuat Webhook Profiles...
        </div>
      ) : profiles.length === 0 ? (
        <div className="rounded-md border border-border bg-surface p-8 text-center text-xs text-muted">
          Belum ada Webhook Profile untuk filter ini. Klik <strong>Tambah Profil</strong> untuk membuat.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-surface">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-[11px] text-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Nama Profil</th>
                <th className="px-4 py-2.5 font-medium">Callback URL</th>
                <th className="px-4 py-2.5 font-medium">Tag Modul</th>
                <th className="px-4 py-2.5 font-medium">Mode</th>
                <th className="px-4 py-2.5 font-medium">Token</th>
                <th className="px-4 py-2.5 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {profiles.map((p) => (
                <tr key={p.id} className="hover:bg-surface-hover/50">
                  <td className="px-4 py-3 font-medium text-foreground">{p.name}</td>
                  <td className="max-w-xs truncate px-4 py-3 font-mono text-[11px] text-muted">
                    {p.callbackUrl}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {(p.moduleTags || ["scheduled_scans"]).map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[11px] text-muted">
                    {p.transform?.normalizer?.mode || "strict_heading"}
                  </td>
                  <td className="px-4 py-3">
                    {p.hasCallbackToken ? (
                      <span className="rounded border border-success-border bg-success-soft px-1.5 py-0.5 text-[10px] text-success">
                        Encrypted
                      </span>
                    ) : (
                      <span className="text-[11px] text-faint">None</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {whPerms.update && (
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground hover:bg-surface-hover"
                        >
                          <Edit3 className="h-3 w-3" />
                          Edit
                        </button>
                      )}
                      {whPerms.delete && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(p.id, p.name)}
                          className="inline-flex items-center gap-1 rounded border border-destructive-border bg-destructive-soft px-2 py-1 text-[11px] text-destructive"
                        >
                          <Trash2 className="h-3 w-3" />
                          Hapus
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-md border border-border bg-surface p-5 text-xs shadow-lg">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="text-base font-semibold text-foreground">
                {editingId ? "Edit Webhook Profile" : "Tambah Webhook Profile"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded p-1 text-muted hover:bg-surface-hover hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3">
              {formError && (
                <div className="rounded border border-destructive-border bg-destructive-soft p-2.5 text-destructive">
                  {formError}
                </div>
              )}

              <div>
                <label className="mb-1 block text-muted">Nama Profil</label>
                <input
                  required
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Misal: Backend GAS MakaryoHub"
                  className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-foreground"
                />
              </div>

              <div>
                <label className="mb-1 block text-muted">Callback URL</label>
                <input
                  required
                  type="url"
                  value={callbackUrl}
                  onChange={(e) => setCallbackUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full rounded-md border border-border bg-background px-3 py-1.5 font-mono text-foreground"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-muted">Callback Token (opsional)</label>
                  {hasCallbackToken && !clearCallbackToken && (
                    <span className="rounded border border-success-border bg-success-soft px-1.5 py-0.5 text-[10px] text-success">
                      Token tersimpan
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={callbackToken}
                  onChange={(e) => {
                    setCallbackToken(e.target.value);
                    setClearCallbackToken(false);
                  }}
                  placeholder={hasCallbackToken ? "Kosongkan untuk mempertahankan token lama" : "X-Callback-Token"}
                  className="w-full rounded-md border border-border bg-background px-3 py-1.5 font-mono text-foreground"
                />
                {hasCallbackToken && (
                  <label className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
                    <input
                      type="checkbox"
                      checked={clearCallbackToken}
                      onChange={(e) => {
                        setClearCallbackToken(e.target.checked);
                        if (e.target.checked) setCallbackToken("");
                      }}
                    />
                    Hapus token tersimpan saat simpan
                  </label>
                )}
              </div>

              {/* Module Tags */}
              <div className="rounded-md border border-border bg-background/60 p-3">
                <div className="mb-1.5 font-medium text-foreground">Tag Modul Penggunaan</div>
                <div className="flex flex-wrap gap-3">
                  {MODULE_TAG_OPTIONS.map((tag) => (
                    <label key={tag.id} className="flex items-center gap-1.5 text-foreground">
                      <input
                        type="checkbox"
                        checked={moduleTags.includes(tag.id)}
                        onChange={() => toggleTag(tag.id)}
                      />
                      {tag.label}
                    </label>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={customTag}
                    onChange={(e) => setCustomTag(e.target.value)}
                    placeholder="Tag modul custom (misal: job_explore)"
                    className="flex-1 rounded-md border border-border bg-background px-2.5 py-1 font-mono text-[11px] text-foreground"
                  />
                  <button
                    type="button"
                    onClick={addCustomTag}
                    className="rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] text-foreground hover:bg-surface-hover"
                  >
                    Tambah Tag
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {moduleTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px]"
                    >
                      {tag}
                      <button type="button" onClick={() => toggleTag(tag)} className="text-faint hover:text-foreground">
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-muted">Delivery Mode</label>
                  <select
                    value={deliveryMode}
                    onChange={(e) => setDeliveryMode(e.target.value as "per_run" | "per_job")}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
                  >
                    <option value="per_run">Per Run (batched)</option>
                    <option value="per_job">Per Job (individual)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-muted">Matching Policy</label>
                  <select
                    value={matchPolicy}
                    onChange={(e) => setMatchPolicy(e.target.value as "new_only" | "all_matches")}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
                  >
                    <option value="new_only">New Only</option>
                    <option value="all_matches">All Matches</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-muted">Description Normalizer Mode</label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as "strict_heading" | "single_description" | "off")}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
                  >
                    <option value="strict_heading">Strict Heading Parser</option>
                    <option value="single_description">Single Description Section</option>
                    <option value="off">Off</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-muted">Bullet Delimiters</label>
                  <input
                    type="text"
                    value={bulletsText}
                    onChange={(e) => setBulletsText(e.target.value)}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2 text-foreground">
                  <input type="checkbox" checked={splitUrlArray} onChange={(e) => setSplitUrlArray(e.target.checked)} />
                  Split URL array (`email` &amp; `applyUrl`)
                </label>
                <label className="flex items-center gap-2 text-foreground">
                  <input type="checkbox" checked={mapCustomCategory} onChange={(e) => setMapCustomCategory(e.target.checked)} />
                  Map `_custom.category` → `category`
                </label>
                <label className="flex items-center gap-2 text-foreground">
                  <input type="checkbox" checked={notifyOnEmpty} onChange={(e) => setNotifyOnEmpty(e.target.checked)} />
                  Notify on empty
                </label>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-muted">Heading Rules (JSON)</label>
                  <button
                    type="button"
                    onClick={() => setHeadingsText(JSON.stringify(DEFAULT_HEADINGS, null, 2))}
                    className="text-[11px] text-faint hover:text-foreground"
                  >
                    Reset default
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={headingsText}
                  onChange={(e) => setHeadingsText(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-muted">Field Renames (JSON)</label>
                  <textarea
                    rows={3}
                    value={renamesText}
                    onChange={(e) => setRenamesText(e.target.value)}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-muted">Static Fields (JSON)</label>
                  <textarea
                    rows={3}
                    value={staticFieldsText}
                    onChange={(e) => setStaticFieldsText(e.target.value)}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-muted">Nested Mappings (JSON)</label>
                  <textarea
                    rows={3}
                    value={nestedMappingsText}
                    onChange={(e) => setNestedMappingsText(e.target.value)}
                    placeholder='{"_custom.logo": "company_logo"}'
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-muted">Field Type Rules (JSON)</label>
                  <textarea
                    rows={3}
                    value={fieldTypesText}
                    onChange={(e) => setFieldTypesText(e.target.value)}
                    placeholder='{"postedAt": "iso_date", "salary": "number"}'
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                  />
                  <p className="mt-0.5 text-[10px] text-faint">Tipe: string, number, boolean, iso_date, first_string, array</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <label className="mb-1 block text-muted">Include Fields (opsional, koma)</label>
                  <input
                    type="text"
                    value={includeFieldsText}
                    onChange={(e) => setIncludeFieldsText(e.target.value)}
                    placeholder="Kosong = kirim semua field"
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-muted">Section Output Keys (JSON, opsional)</label>
                  <textarea
                    rows={2}
                    value={sectionSchemaText}
                    onChange={(e) => setSectionSchemaText(e.target.value)}
                    placeholder='{"sectionsKey": "sections", "itemsKey": "items"}'
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-md border border-border bg-background/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium text-foreground">Preview &amp; Test Mock Payload</div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={previewing}
                      onClick={() => void handlePreviewOrMockTest(false)}
                      className="rounded border border-border bg-surface px-2.5 py-1 text-[11px] text-foreground hover:bg-surface-hover disabled:opacity-50"
                    >
                      {previewing ? "Memproses..." : "Preview Output"}
                    </button>
                    {(whPerms.create || whPerms.update) && (
                    <button
                      type="button"
                      disabled={previewing || !callbackUrl.trim()}
                      onClick={() => void handlePreviewOrMockTest(true)}
                      className="rounded border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
                    >
                      Test Kirim Mock Payload
                    </button>
                    )}
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={mockJobText}
                  onChange={(e) => setMockJobText(e.target.value)}
                  className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[10px] text-foreground"
                />
                {previewOutput && (
                  <div className="space-y-1">
                    <div className="text-[10px] text-muted">Hasil Transformasi ({previewMeta})</div>
                    <pre className="max-h-48 overflow-auto rounded border border-border bg-surface p-2 font-mono text-[10px] text-foreground">
                      {previewOutput}
                    </pre>
                  </div>
                )}
              </div>

              {testResult && (
                <div
                  className={`space-y-2 rounded border px-3 py-2 text-[11px] ${
                    testResult.ok
                      ? "border-success-border bg-success-soft text-success"
                      : "border-destructive-border bg-destructive-soft text-destructive"
                  }`}
                >
                  <div className="flex items-center gap-2 font-medium">
                    {testResult.ok ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
                    <span>{testResult.text}</span>
                  </div>
                  {testResult.responseBody && (
                    <pre className="max-h-56 overflow-auto rounded border border-border bg-background p-2.5 font-mono text-[10px] leading-relaxed text-foreground whitespace-pre-wrap break-words">
                      {testResult.responseBody}
                    </pre>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <button
                  type="button"
                  disabled={!callbackUrl.trim() || testing}
                  onClick={() => void handleTest()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-foreground hover:bg-surface-hover disabled:opacity-50"
                >
                  {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  Test Webhook
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-md border border-border px-3 py-1.5 text-muted hover:bg-surface-hover hover:text-foreground"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-1.5 font-medium text-brand-foreground hover:bg-brand-200 disabled:opacity-50"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {editingId ? "Simpan Perubahan" : "Buat Profil"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
