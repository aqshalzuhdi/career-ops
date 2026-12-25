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
import { WebhookTypesPanel, type WebhookTypeItem } from "@/components/webhook-profiles/webhook-types-panel";
import {
  FieldTypesBuilder,
  HeadingRulesBuilder,
  IncludeFieldsBuilder,
  KeyValueRowsBuilder,
  SectionSchemaBuilder,
  UrlExtractRulesBuilder,
  fieldTypeRowsToObj,
  kvRowsToObj,
  objToFieldTypeRows,
  objToKvRows,
  type FieldTypeRow,
  type KvRow,
  type UrlExtractRuleRow,
} from "@/components/webhook-profiles/webhook-transform-builders";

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
    sectionType: "TEXT",
    itemType: "UNORDERED_LIST",
    title: "Job Description",
    aliases: ["Jobdesk", "Deskripsi Pekerjaan", "Job Description", "Tanggung Jawab", "Responsibilities", "Tugas"],
  },
  {
    sectionType: "TEXT",
    itemType: "UNORDERED_LIST",
    title: "Requirements",
    aliases: ["Kualifikasi", "Persyaratan", "Requirements", "Qualifications", "Syarat"],
  },
  {
    sectionType: "TEXT",
    itemType: "UNORDERED_LIST",
    title: "Benefits",
    aliases: ["Benefit", "Fasilitas", "Benefits", "Keuntungan"],
  },
  {
    sectionType: "TEXT",
    itemType: "PARAGRAPH",
    title: "Notes",
    aliases: ["Penempatan", "Lokasi Kerja", "Placement", "Work Location", "Notes"],
  },
  {
    sectionType: "CALLOUT",
    itemType: "PARAGRAPH",
    title: "How to Apply",
    aliases: ["Cara Melamar", "How to Apply"],
  },
];

const DEFAULT_BULLETS = ["•", "\n- ", "\n* ", "\n· "];

function formatBulletDelimiters(list: string[]): string {
  return list.map((item) => String(item ?? "").replace(/\n/g, "\\n")).join(", ");
}

function parseBulletDelimiters(text: string): string[] {
  return text
    .split(",")
    .map((raw) => raw.replace(/^\s+/, "").replace(/\\n/g, "\n"))
    .map((token) => (token.startsWith("\n") ? token.replace(/\s+$/, (ws) => (ws.length > 0 ? " " : "")) : token.trim()))
    .filter((token) => token.length > 0);
}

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
  const [activeTab, setActiveTab] = useState<"profiles" | "types">("profiles");
  const [masterTypes, setMasterTypes] = useState<WebhookTypeItem[]>([]);
  const [typesLoading, setTypesLoading] = useState(false);
  const [whPerms, setWhPerms] = useState({ create: false, update: false, delete: false });
  const [typePerms, setTypePerms] = useState({ read: false, create: false, update: false, delete: false });

  async function fetchMasterTypes() {
    setTypesLoading(true);
    try {
      const res = await fetch("/api/webhook-types", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setMasterTypes(Array.isArray(data?.types) ? data.types : []);
      }
    } catch {
      // handled gracefully
    } finally {
      setTypesLoading(false);
    }
  }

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
        const canReadTypes = isAll || perms.includes("setup.webhook_types.read");
        setTypePerms({
          read: canReadTypes,
          create: isAll || perms.includes("setup.webhook_types.create"),
          update: isAll || perms.includes("setup.webhook_types.update"),
          delete: isAll || perms.includes("setup.webhook_types.delete"),
        });
        if (canReadTypes) void fetchMasterTypes();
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
  const [bulletsText, setBulletsText] = useState(formatBulletDelimiters(DEFAULT_BULLETS));
  const [splitUrlArray, setSplitUrlArray] = useState(true);
  const [mapCustomCategory, setMapCustomCategory] = useState(true);
  const [flattenCustom, setFlattenCustom] = useState(false);
  const [urlExtractRules, setUrlExtractRules] = useState<UrlExtractRuleRow[]>([]);
  const [headingRows, setHeadingRows] = useState<WebhookHeadingRule[]>(DEFAULT_HEADINGS);
  const [renameRows, setRenameRows] = useState<KvRow[]>([]);
  const [staticRows, setStaticRows] = useState<KvRow[]>([]);
  const [nestedRows, setNestedRows] = useState<KvRow[]>([]);
  const [fieldTypeRows, setFieldTypeRows] = useState<FieldTypeRow[]>([]);
  const [includeFields, setIncludeFields] = useState<string[]>([]);
  const [sectionSchema, setSectionSchema] = useState<Record<string, string>>({});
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
    setBulletsText(formatBulletDelimiters(DEFAULT_BULLETS));
    setSplitUrlArray(true);
    setMapCustomCategory(true);
    setFlattenCustom(false);
    setUrlExtractRules([]);
    setHeadingRows(DEFAULT_HEADINGS.map((h) => ({ ...h, aliases: [...h.aliases] })));
    setRenameRows([]);
    setStaticRows([]);
    setNestedRows([]);
    setFieldTypeRows([]);
    setIncludeFields([]);
    setSectionSchema({});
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
    setBulletsText(formatBulletDelimiters(p.transform?.normalizer?.bulletDelimiters ?? DEFAULT_BULLETS));
    setSplitUrlArray(p.transform?.mapper?.splitUrlArray !== false);
    setMapCustomCategory(p.transform?.mapper?.mapCustomCategory !== false);
    setFlattenCustom(p.transform?.mapper?.flattenCustom === true);
    setUrlExtractRules(Array.isArray(p.transform?.mapper?.urlExtractRules) ? p.transform.mapper.urlExtractRules.map((r) => ({ ...r })) : []);
    setHeadingRows(
      (p.transform?.normalizer?.headings ?? DEFAULT_HEADINGS).map((h) => ({
        ...h,
        itemType: h.itemType || "UNORDERED_LIST",
        aliases: [...(h.aliases || [])],
      }))
    );
    setRenameRows(objToKvRows(p.transform?.mapper?.fieldRenames));
    setStaticRows(objToKvRows(p.transform?.mapper?.staticFields));
    setNestedRows(objToKvRows(p.transform?.mapper?.nestedMappings));
    setFieldTypeRows(objToFieldTypeRows(p.transform?.mapper?.fieldTypes));
    setIncludeFields(Array.isArray(p.transform?.mapper?.includeFields) ? [...p.transform.mapper.includeFields] : []);
    setSectionSchema({ ...(p.transform?.mapper?.sectionSchema ?? {}) });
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
    const h = headingRows
      .filter((row) => row.sectionType.trim() && row.title.trim())
      .map((row) => ({
        sectionType: row.sectionType.trim(),
        itemType: (row.itemType || "UNORDERED_LIST").trim(),
        title: row.title.trim(),
        aliases: row.aliases.length > 0 ? row.aliases : [row.title.trim()],
      }));
    const r = kvRowsToObj(renameRows);
    const s = kvRowsToObj(staticRows);
    const nm = kvRowsToObj(nestedRows);
    const ft = fieldTypeRowsToObj(fieldTypeRows);
    const ss = Object.fromEntries(
      Object.entries(sectionSchema).filter(([, v]) => String(v || "").trim().length > 0)
    );
    return {
      normalizer: {
        mode,
        bulletDelimiters: parseBulletDelimiters(bulletsText),
        headings: h,
      },
      mapper: {
        splitUrlArray,
        mapCustomCategory,
        flattenCustom,
        ...(urlExtractRules.filter((r) => r.targetField.trim() && r.pattern.trim()).length > 0
          ? { urlExtractRules: urlExtractRules.filter((r) => r.targetField.trim() && r.pattern.trim()) }
          : {}),
        ...(Object.keys(nm).length > 0 ? { nestedMappings: nm } : {}),
        ...(Object.keys(ft).length > 0 ? { fieldTypes: ft } : {}),
        ...(Object.keys(ss).length > 0 ? { sectionSchema: ss } : {}),
        ...(includeFields.length > 0 ? { includeFields } : {}),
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
                  name="webhook-callback-token-new"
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
                    placeholder="•, \n- , \n* , \n· , <p>, <br />"
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground"
                  />
                  <p className="mt-1 text-[11px] text-muted">
                    Pisahkan dengan koma; gunakan <code className="font-mono">\n- </code> untuk bullet baris baru dan <code className="font-mono">&lt;br /&gt;</code> untuk jeda HTML.
                  </p>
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
                  <input type="checkbox" checked={flattenCustom} onChange={(e) => setFlattenCustom(e.target.checked)} />
                  Flatten semua `_custom.*` → top-level (`_custom.X` → `X`)
                </label>
                <label className="flex items-center gap-2 text-foreground">
                  <input type="checkbox" checked={notifyOnEmpty} onChange={(e) => setNotifyOnEmpty(e.target.checked)} />
                  Notify on empty
                </label>
              </div>

              <UrlExtractRulesBuilder rows={urlExtractRules} onChange={setUrlExtractRules} />

              <HeadingRulesBuilder
                rows={headingRows}
                sectionTypes={masterTypes.filter((t) => t.group === "section")}
                itemTypes={masterTypes.filter((t) => t.group === "item")}
                onChange={setHeadingRows}
                onReset={() => setHeadingRows(DEFAULT_HEADINGS.map((h) => ({ ...h, aliases: [...h.aliases] })))}
              />

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <KeyValueRowsBuilder
                  title="Field Renames"
                  hint="Ubah nama key top-level (contoh: title → position)."
                  keyPlaceholder="field_asal"
                  valuePlaceholder="field_tujuan"
                  rows={renameRows}
                  onChange={setRenameRows}
                />
                <KeyValueRowsBuilder
                  title="Static Fields"
                  hint="Sisipkan nilai tetap di setiap payload (contoh: source → career-ops)."
                  keyPlaceholder="nama_key"
                  valuePlaceholder="nilai_tetap"
                  rows={staticRows}
                  onChange={setStaticRows}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <KeyValueRowsBuilder
                  title="Nested Mappings"
                  hint="Petakan path nested ke key baru (contoh: _custom.logo → company_logo)."
                  keyPlaceholder="_custom.logo"
                  valuePlaceholder="company_logo"
                  rows={nestedRows}
                  onChange={setNestedRows}
                />
                <FieldTypesBuilder rows={fieldTypeRows} onChange={setFieldTypeRows} />
              </div>

              <IncludeFieldsBuilder fields={includeFields} onChange={setIncludeFields} />
              <SectionSchemaBuilder schema={sectionSchema} onChange={setSectionSchema} />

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
