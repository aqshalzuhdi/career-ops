"use client";

import { confirmAction, toastSuccess } from "@/lib/swal";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ExternalLink, Loader2, MapPin, Pencil, Plus, Power, Radar, RefreshCw, Save, Sparkles, Trash2, Wrench } from "@/components/icons";
import { AiModelPicker, readFeatureModelOverride } from "@/components/ai-model-picker";
import { PromptPipelinePicker, readFeaturePipelineOverride } from "@/components/prompt-pipeline-picker";
import { CompanyLogo } from "@/components/company-logo";
import { useJobs, type Job } from "@/components/jobs/job-store";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/cn";
import type { WatchedCompany } from "@/lib/portals-config.mjs";
import { ExtractionSchemaEditor, type PortalExtractionTarget } from "@/components/portals/extraction-schema-editor";
import { KeywordField, KEYWORD_FIELD_STYLE } from "@/components/explore/filter-builder";
import { UrlAnalysisWorkbench } from "@/components/portals/url-analysis-workbench";
import { useT } from "@/components/i18n-provider";
import { rich } from "@/lib/i18n/rich";
import type { T } from "@/lib/i18n";

type Company = { name: string; status: string; detail: string };
type VaultAuthType = "none" | "form_login" | "cookie_import" | "bearer_token";
type VaultStrategy = "api_replay" | "playwright_dom";
type VaultUserPortal = {
  id: string;
  portalKey: string;
  displayName: string;
  careersUrl: string;
  provider: string;
  enabled: boolean;
};
type VaultCredential = {
  id: string;
  userPortalId: string | null;
  portalKey: string;
  displayName: string;
  loginUrl: string;
  exploreUrl: string;
  authType: VaultAuthType;
  username: string;
  hasPassword: boolean;
  strategy: VaultStrategy;
  healthStatus: string;
  hasSession: boolean;
  lastErrorMessage: string | null;
};
type Result = { available: boolean; configured: boolean; companies: Company[]; error?: string };
type AddedPortalItem = {
  name: string;
  careers_url: string;
  provider?: string;
  reason?: string;
  httpStatus: number | null;
};
type PortalScanResult = {
  today: string;
  addedCount: number;
  addedPortals: AddedPortalItem[];
  rejectedPortals: Array<{ name: string; careers_url: string; status: number | null }>;
  companies: WatchedCompany[];
  aiSummary: string;
  usage: { provider: string; model: string; totalTokens: number } | null;
};

type TitleFilter = { positive: string[]; negative: string[] };
type LocationFilter = { allow: string[]; block: string[]; always_allow: string[]; block_hard: string[] };

const SUGGESTED_PORTALS = [
  { name: "PT Astra Honda Motor (AHM)", careers_url: "https://recruitment.astra-honda.com/", provider: "ahm", tag: "Indonesia / Otomotif" },
  { name: "Indofood", careers_url: "https://career.indofood.com/vacancy.aspx", provider: "indofood", tag: "Indonesia / FMCG" },
  { name: "PT Siantar Top Tbk", careers_url: "https://karir.siantartop.co.id/", provider: "siantartop", tag: "Jawa Timur / FMCG" },
  { name: "Kalibrr Indonesia", careers_url: "https://www.kalibrr.com/id-ID/job-board/1", provider: "kalibrr", tag: "Indonesia / Job Board" },
  { name: "Xendit", careers_url: "https://boards.greenhouse.io/xendit", provider: "greenhouse", tag: "Indonesia / APAC" },
  { name: "Grab", careers_url: "https://jobs.lever.co/grab", provider: "lever", tag: "SEA / Remote" },
  { name: "Mekari", careers_url: "https://jobs.lever.co/mekari", provider: "lever", tag: "Indonesia" },
  { name: "Kredivo", careers_url: "https://jobs.lever.co/kredivo", provider: "lever", tag: "Indonesia" },
  { name: "Stripe", careers_url: "https://boards.greenhouse.io/stripe", provider: "greenhouse", tag: "Global / APAC" },
  { name: "GitLab", careers_url: "https://boards.greenhouse.io/gitlab", provider: "greenhouse", tag: "Remote" },
  { name: "Anthropic", careers_url: "https://job-boards.greenhouse.io/anthropic", provider: "greenhouse", tag: "AI Lab" },
  { name: "OpenAI", careers_url: "https://jobs.ashbyhq.com/openai", provider: "ashby", tag: "AI Lab" },
  { name: "Intercom", careers_url: "https://job-boards.greenhouse.io/intercom", provider: "greenhouse", tag: "Global Tech" },
  { name: "Linear", careers_url: "https://jobs.ashbyhq.com/linear", provider: "ashby", tag: "Remote Tech" },
  { name: "Vercel", careers_url: "https://boards.greenhouse.io/vercel", provider: "greenhouse", tag: "Remote Tech" },
  { name: "ElevenLabs", careers_url: "https://jobs.ashbyhq.com/elevenlabs", provider: "ashby", tag: "AI Lab" },
];

const ATS_PROVIDERS = [
  { value: "greenhouse", label: "Greenhouse" },
  { value: "lever", label: "Lever" },
  { value: "ashby", label: "Ashby" },
  { value: "workday", label: "Workday" },
  { value: "workable", label: "Workable" },
  { value: "smartrecruiters", label: "SmartRecruiters" },
  { value: "breezy", label: "Breezy" },
  { value: "personio", label: "Personio" },
  { value: "recruitee", label: "Recruitee" },
];

const PROVIDERS = [
  { value: "", label: "Auto-detect dari URL" },
  { value: "generic-web", label: "Custom Portal (Extraction Schema / JSON-LD)" },
  ...ATS_PROVIDERS,
];

const TONE: Record<string, { dot: string; chip: string }> = {
  live: { dot: "bg-success", chip: "bg-success-soft text-success" },
  empty: { dot: "bg-warning", chip: "bg-warning-soft text-warning" },
  broken: { dot: "bg-destructive", chip: "bg-destructive-soft text-destructive" },
  skipped: { dot: "bg-surface-hover", chip: "bg-surface-hover text-muted" },
};

function portalStatusLabel(t: T, status: string): string {
  switch (status) {
    case "live":
      return t("live");
    case "empty":
      return t("live · empty");
    case "broken":
      return t("broken");
    default:
      return t("no ATS");
  }
}

const ORDER: Record<string, number> = { broken: 0, empty: 1, live: 2, skipped: 3 };

function parseList(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function PortalsView({
  watched: initialWatched,
  initialTitleFilter,
  initialLocationFilter,
  target = "portals.yml",
  isSetup = false,
}: {
  watched: WatchedCompany[];
  initialTitleFilter: TitleFilter;
  initialLocationFilter: LocationFilter;
  target?: string;
  isSetup?: boolean;
}) {
  const t = useT();
  const [companiesList, setCompaniesList] = useState<WatchedCompany[]>(initialWatched);
  const [res, setRes] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const { jobs, startJob } = useJobs();

  const [allowInput, setAllowInput] = useState<string[]>(initialLocationFilter.allow);
  const [alwaysAllowInput, setAlwaysAllowInput] = useState<string[]>(initialLocationFilter.always_allow);
  const [blockInput, setBlockInput] = useState<string[]>(initialLocationFilter.block);
  const [positiveInput, setPositiveInput] = useState<string[]>(initialTitleFilter.positive);
  const [negativeInput, setNegativeInput] = useState<string[]>(initialTitleFilter.negative);
  const [savingFilters, setSavingFilters] = useState(false);
  const [filterMsg, setFilterMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [formName, setFormName] = useState("");
  const [formUrl, setFormUrl] = useState("");
  const [formProvider, setFormProvider] = useState("");
  const [formEnabled, setFormEnabled] = useState(true);
  const [extractionTarget, setExtractionTarget] = useState<PortalExtractionTarget | null>(null);
  const [draftConfirm, setDraftConfirm] = useState<{
    name: string;
    careers_url: string;
    provider: string;
    requiresLogin: boolean;
    extraction: Record<string, unknown>;
  } | null>(null);
  const [analyzerOpen, setAnalyzerOpen] = useState(false);
  const [savingCompany, setSavingCompany] = useState(false);
  const [companyErr, setCompanyErr] = useState<string | null>(null);
  const [vaultUserPortals, setVaultUserPortals] = useState<VaultUserPortal[]>([]);
  const [vaultCreds, setVaultCreds] = useState<VaultCredential[]>([]);
  const [formAuthEnabled, setFormAuthEnabled] = useState(false);
  const [formAuthCredId, setFormAuthCredId] = useState<string | null>(null);
  const [formLoginUrl, setFormLoginUrl] = useState("");
  const [formAuthType, setFormAuthType] = useState<VaultAuthType>("form_login");
  const [formAuthStrategy, setFormAuthStrategy] = useState<VaultStrategy>("playwright_dom");
  const [formAuthUsername, setFormAuthUsername] = useState("");
  const [formAuthPassword, setFormAuthPassword] = useState("");
  const [formAuthHasPassword, setFormAuthHasPassword] = useState(false);
  const [formAuthStatus, setFormAuthStatus] = useState<string | null>(null);
  const [formAuthHasSession, setFormAuthHasSession] = useState(false);

  async function refreshVault(): Promise<{ userPortals: VaultUserPortal[]; portals: VaultCredential[] } | null> {
    try {
      const r = await fetch("/api/portals/vault", { cache: "no-store" });
      if (!r.ok) return null;
      const data = await r.json();
      const userPortals = Array.isArray(data.userPortals) ? (data.userPortals as VaultUserPortal[]) : [];
      const portals = Array.isArray(data.portals) ? (data.portals as VaultCredential[]) : [];
      setVaultUserPortals(userPortals);
      setVaultCreds(portals);
      return { userPortals, portals };
    } catch {
      return null;
    }
  }

  useEffect(() => {
    void refreshVault();
  }, []);

  function findVaultMatch(
    name: string,
    careersUrl: string,
    userPortals: VaultUserPortal[] = vaultUserPortals,
    creds: VaultCredential[] = vaultCreds,
  ): { userPortal: VaultUserPortal | null; cred: VaultCredential | null } {
    const normUrl = careersUrl.trim().toLowerCase().replace(/\/+$/, "");
    const normName = name.trim().toLowerCase();
    const userPortal =
      userPortals.find((u) => u.careersUrl.trim().toLowerCase().replace(/\/+$/, "") === normUrl) ||
      userPortals.find((u) => u.displayName.trim().toLowerCase() === normName) ||
      null;
    const cred =
      (userPortal ? creds.find((cr) => cr.userPortalId === userPortal.id) : undefined) ||
      creds.find((cr) => cr.displayName.trim().toLowerCase() === normName) ||
      null;
    return { userPortal, cred };
  }

  function resetAuthFields() {
    setFormAuthEnabled(false);
    setFormAuthCredId(null);
    setFormLoginUrl("");
    setFormAuthType("form_login");
    setFormAuthStrategy("playwright_dom");
    setFormAuthUsername("");
    setFormAuthPassword("");
    setFormAuthHasPassword(false);
    setFormAuthStatus(null);
    setFormAuthHasSession(false);
  }
  const [addingSuggested, setAddingSuggested] = useState<string | null>(null);
  const [scanFocus, setScanFocus] = useState("");
  const [scanningPortals, setScanningPortals] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<PortalScanResult | null>(null);

  async function runPortalScan() {
    setScanningPortals(true);
    setScanError(null);
    try {
      const ov = readFeatureModelOverride("portals-scan");
      const r = await fetch("/api/portals/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: scanFocus.trim() || undefined,
          allow: allowInput,
          always_allow: alwaysAllowInput,
          block: blockInput,
          positive: positiveInput,
          negative: negativeInput,
          ...ov,
          ...readFeaturePipelineOverride("portal_scan"),
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setScanError(d?.error || `Gagal scan portal (${r.status})`);
      } else {
        const result = d as PortalScanResult;
        setScanResult(result);
        if (Array.isArray(result.companies)) {
          setCompaniesList(result.companies);
        }
      }
    } catch (e) {
      setScanError(e instanceof Error ? e.message : "Gagal menghubungi server");
    } finally {
      setScanningPortals(false);
    }
  }

  async function addSuggestedPortal(item: (typeof SUGGESTED_PORTALS)[number]) {
    setAddingSuggested(item.name);
    try {
      const r = await fetch("/api/portals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add_company",
          name: item.name,
          careers_url: item.careers_url,
          provider: item.provider,
          enabled: true,
        }),
      });
      if (r.ok) {
        const data = await r.json();
        setCompaniesList(data.companies ?? []);
      }
    } finally {
      setAddingSuggested(null);
    }
  }

  const fixByCompany = useMemo(() => {
    const m = new Map<string, (typeof jobs)[number]>();
    for (const j of jobs) {
      if (j.kind !== "fix-portal" || !j.input) continue;
      const ex = m.get(j.input);
      if (!ex || j.startedAt > ex.startedAt) m.set(j.input, j);
    }
    return m;
  }, [jobs]);

  function check() {
    setLoading(true);
    fetch("/api/portals/verify")
      .then((r) => r.json())
      .then(setRes)
      .catch(() => setRes({ available: false, configured: false, companies: [] }))
      .finally(() => setLoading(false));
  }

  function openAddModal() {
    setEditIndex(null);
    setFormName("");
    setFormUrl("");
    setFormProvider("");
    setFormEnabled(true);
    resetAuthFields();
    setCompanyErr(null);
    setModalOpen(true);
  }

  function openEditModal(c: WatchedCompany) {
    setEditIndex(c.index);
    setFormName(c.name);
    setFormUrl(c.careers_url);
    setFormProvider(c.provider || "");
    setFormEnabled(c.enabled);
    const { cred } = findVaultMatch(c.name, c.careers_url);
    if (cred) {
      setFormAuthEnabled(true);
      setFormAuthCredId(cred.id);
      setFormLoginUrl(cred.loginUrl || c.careers_url || "");
      setFormAuthType(cred.authType || "form_login");
      setFormAuthStrategy(cred.strategy || "playwright_dom");
      setFormAuthUsername(cred.username || "");
      setFormAuthPassword("");
      setFormAuthHasPassword(Boolean(cred.hasPassword));
      setFormAuthStatus(cred.healthStatus || null);
      setFormAuthHasSession(Boolean(cred.hasSession));
    } else {
      resetAuthFields();
      setFormLoginUrl(c.careers_url || "");
    }
    setCompanyErr(null);
    setModalOpen(true);
  }

  async function saveCompany(e: React.FormEvent) {
    e.preventDefault();
    setSavingCompany(true);
    setCompanyErr(null);
    try {
      const payload =
        editIndex === null
          ? {
              action: "add_company",
              name: formName,
              careers_url: formUrl,
              provider: formProvider,
              enabled: formEnabled,
            }
          : {
              action: "update_company",
              index: editIndex,
              name: formName,
              careers_url: formUrl,
              provider: formProvider,
              enabled: formEnabled,
            };
      const r = await fetch("/api/portals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await r.json();
      if (!r.ok) {
        setCompanyErr(data.error || "Gagal menyimpan portal");
      } else {
        setCompaniesList(data.companies ?? []);
        if (formAuthEnabled) {
          const fresh = await refreshVault();
          const { userPortal } = findVaultMatch(
            formName,
            formUrl,
            fresh?.userPortals ?? vaultUserPortals,
            fresh?.portals ?? vaultCreds,
          );
          if (!userPortal) {
            setCompanyErr("Portal tersimpan, tetapi gagal mencocokkan ID portal di Vault untuk menyimpan kredensial login.");
            return;
          }
          const authPayload: Record<string, unknown> = {
            displayName: formName.trim(),
            loginUrl: (formLoginUrl.trim() || formUrl.trim()),
            exploreUrl: formUrl.trim(),
            authType: formAuthType,
            strategy: formAuthStrategy,
            loginUsername: formAuthUsername.trim(),
            enabled: true,
          };
          if (formAuthPassword.trim()) {
            authPayload.loginPassword = formAuthPassword.trim();
          }
          const vr = formAuthCredId
            ? await fetch(`/api/portals/vault/${encodeURIComponent(formAuthCredId)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(authPayload),
              })
            : await fetch("/api/portals/vault", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...authPayload, userPortalId: userPortal.id }),
              });
          const vData = await vr.json().catch(() => ({}));
          if (!vr.ok) {
            setCompanyErr(String(vData.error || "Portal tersimpan, tetapi gagal menyimpan kredensial login."));
            return;
          }
          await refreshVault();
        } else if (formAuthCredId) {
          const dr = await fetch(`/api/portals/vault/${encodeURIComponent(formAuthCredId)}`, {
            method: "DELETE",
          });
          if (!dr.ok) {
            const dData = await dr.json().catch(() => ({}));
            setCompanyErr(String(dData.error || "Portal tersimpan, tetapi gagal menghapus kredensial login."));
            return;
          }
          await refreshVault();
        }
        setModalOpen(false);
      }
    } catch {
      setCompanyErr("Gagal menghubungi server");
    } finally {
      setSavingCompany(false);
    }
  }

  async function toggleCompany(c: WatchedCompany) {
    const r = await fetch("/api/portals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update_company", index: c.index, enabled: !c.enabled }),
    });
    if (r.ok) {
      const data = await r.json();
      setCompaniesList(data.companies ?? []);
    }
  }

  async function deleteCompany(c: WatchedCompany) {
    if (!(await confirmAction({ title: "Hapus Perusahaan?", text: `Hapus "${c.name}" dari daftar portal yang dipantau?`, confirmText: "Ya, Hapus", danger: true }))) return;
    const r = await fetch("/api/portals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_company", index: c.index }),
    });
    if (r.ok) {
      const data = await r.json();
      setCompaniesList(data.companies ?? []);
      toastSuccess("Perusahaan dihapus dari daftar portal.");
    }
  }

  async function saveFilters(e: React.FormEvent) {
    e.preventDefault();
    setSavingFilters(true);
    setFilterMsg(null);
    try {
      const r = await fetch("/api/portals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_filters",
          allow: allowInput,
          always_allow: alwaysAllowInput,
          block: blockInput,
          positive: positiveInput,
          negative: negativeInput,
        }),
      });
      const data = await r.json();
      if (!r.ok) {
        setFilterMsg({ ok: false, text: data.error || "Gagal menyimpan filter" });
      } else {
        setFilterMsg({ ok: true, text: "Filter lokasi & role berhasil disimpan ke konfigurasi portal." });
      }
    } catch {
      setFilterMsg({ ok: false, text: "Gagal menghubungi server" });
    } finally {
      setSavingFilters(false);
    }
  }

  const companies = res?.companies ?? [];
  const broken = companies.filter((c) => c.status === "broken");
  const liveN = companies.filter((c) => c.status === "live" || c.status === "empty").length;
  const sorted = [...companies].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9));

  const scannedCount = companiesList.filter((c) => c.enabled).length;

  const addedNames = useMemo(
    () => new Set(companiesList.map((c) => c.name.trim().toLowerCase())),
    [companiesList],
  );

  return (
    <div className="space-y-6">
      {isSetup && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-brand/40 bg-brand-soft p-4">
          <div>
            <p className="text-sm font-semibold text-foreground">
              CV tersimpan! Langkah berikutnya: atur Portal &amp; Kunci Lokasi
            </p>
            <p className="mt-0.5 text-xs text-muted">
              Pilih perusahaan dari Suggested Portals atau tambah URL sendiri, lalu kunci lokasi agar hasil scan Explore tidak terlalu luas.
            </p>
          </div>
          <Link
            href="/explore?preset=my-portals&run=1"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-2 text-xs font-medium text-brand-foreground transition-colors hover:bg-brand-200",
              companiesList.length === 0 && "pointer-events-none opacity-50",
            )}
          >
            Lanjut Scan di Explore
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      )}
      <form onSubmit={saveFilters} className="rounded-md border border-border bg-surface p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MapPin className="size-4 text-brand-text" />
            <h2 className="text-sm font-semibold text-foreground">Lokasi yang Dikunci &amp; Filter Role</h2>
          </div>
          <button
            type="submit"
            disabled={savingFilters}
            className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-50"
          >
            {savingFilters ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            Simpan Filter
          </button>
        </div>
        <p className="mt-1 text-xs text-muted">
          Pengaturan ini mengunci lokasi dan role di <code className="text-foreground">{target}</code> sehingga Explore dan scanner hanya mengambil lowongan yang sesuai. Pisahkan dengan koma.
        </p>

        <style>{KEYWORD_FIELD_STYLE}</style>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Lokasi Dikunci (Allow)</label>
            <KeywordField
              ariaLabel="Lokasi Dikunci (Allow)"
              values={allowInput}
              tone="inc"
              placeholder="Indonesia, Jakarta, Surabaya, Remote"
              onChange={setAllowInput}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Selalu Izinkan (Always Allow)</label>
            <KeywordField
              ariaLabel="Selalu Izinkan (Always Allow)"
              values={alwaysAllowInput}
              tone="inc"
              placeholder="Remote APAC, Worldwide"
              onChange={setAlwaysAllowInput}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Blokir Lokasi (Block)</label>
            <KeywordField
              ariaLabel="Blokir Lokasi (Block)"
              values={blockInput}
              tone="exc"
              placeholder="US only, Europe only, Onsite London"
              onChange={setBlockInput}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground">Target Role (Positive)</label>
            <KeywordField
              ariaLabel="Target Role (Positive)"
              values={positiveInput}
              tone="inc"
              placeholder="Frontend, Fullstack, Flutter, Backend"
              onChange={setPositiveInput}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-foreground">Exclude Role (Negative)</label>
            <KeywordField
              ariaLabel="Exclude Role (Negative)"
              values={negativeInput}
              tone="exc"
              placeholder="Intern, Sales, Marketing, Principal"
              onChange={setNegativeInput}
            />
          </div>
        </div>

        {filterMsg && (
          <p className={cn("mt-3 text-xs", filterMsg.ok ? "text-success" : "text-destructive")}>
            {filterMsg.text}
          </p>
        )}
      </form>

      <div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 max-sm:min-h-[44px]"
          >
            <Plus className="size-4" />
            Tambah Portal
          </button>
          <button
            type="button"
            onClick={() => setAnalyzerOpen(true)}
            className="inline-flex items-center gap-2 rounded-md border border-brand/40 bg-brand-soft px-4 py-2 text-sm font-medium text-brand-text transition-colors hover:bg-brand hover:text-brand-foreground max-sm:min-h-[44px]"
          >
            <Sparkles className="size-4" />
            Analyze URL
          </button>
          <button
            type="button"
            onClick={check}
            disabled={loading || companiesList.length === 0}
            className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover disabled:opacity-50 max-sm:min-h-[44px]"
          >
            {loading ? <Loader2 className="size-4 animate-spin" /> : <Radar className="size-4" />}
            {t("Check portal health")}
          </button>
          {loading && <span className="text-xs text-faint">{t("Probing each company's ATS… (~30–60s)")}</span>}
        </div>

        <div className="mt-4 rounded-md border border-border bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="size-4 text-brand-text" />
              <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground">Suggested Portals</h3>
            </div>
            <span className="text-[11px] text-faint">Klik untuk langsung menambahkan ke konfigurasi portal</span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {SUGGESTED_PORTALS.map((sp) => {
              const exists = addedNames.has(sp.name.toLowerCase());
              const busy = addingSuggested === sp.name;
              return (
                <div
                  key={sp.name}
                  className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-foreground">{sp.name}</p>
                    <p className="truncate text-[11px] text-faint">{sp.tag} · {sp.provider}</p>
                  </div>
                  <button
                    type="button"
                    disabled={exists || busy}
                    onClick={() => addSuggestedPortal(sp)}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                      exists
                        ? "border-success/30 bg-success-soft text-success"
                        : "border-border bg-surface text-foreground hover:bg-surface-hover",
                    )}
                  >
                    {busy ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : exists ? (
                      <Check className="size-3" />
                    ) : (
                      <Plus className="size-3" />
                    )}
                    {exists ? "Ditambahkan" : "Tambah"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {companiesList.length === 0 ? (
          <div className="mt-4 rounded-md border border-dashed border-border bg-surface p-6 text-center">
            <p className="text-sm font-medium text-foreground">Belum ada portal perusahaan yang ditambahkan</p>
            <p className="mt-1 text-xs text-muted">
              Klik <strong>Tambah Portal</strong> untuk memasukkan link halaman karier perusahaan yang ingin kamu scan secara spesifik.
            </p>
          </div>
        ) : (
          <div className="mt-4">
            <p className="text-sm text-muted">
              {rich(t("{scanned} scanned · {paused} paused · run a health check to see which boards still answer"), {
                scanned: <span className="tabular-nums text-foreground">{scannedCount}</span>,
                paused: <span className="tabular-nums">{companiesList.length - scannedCount}</span>,
              })}
            </p>
            <ul className="mt-3 divide-y divide-border overflow-hidden rounded-md border border-border bg-surface">
              {companiesList.map((c) => (
                <li key={`${c.index}-${c.name}`} className={cn("flex flex-wrap items-center gap-3 px-4 py-2.5", !c.enabled && "opacity-60")}>
                  <CompanyLogo name={c.name} size={20} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-foreground">{c.name}</span>
                      {c.provider && (
                        <span className="rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[10px] text-muted">
                          {c.provider}
                        </span>
                      )}
                      {!c.enabled && (
                        <span className="rounded bg-surface-hover px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                          {t("paused")}
                        </span>
                      )}
                    </div>
                    <p className="truncate font-mono text-xs text-faint">{c.careers_url || c.host}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                          (c as Record<string, unknown>).extraction_status === "Custom Schema"
                            ? "border-success-border bg-success-soft text-success"
                            : (c as Record<string, unknown>).extraction_status === "Configuration Invalid"
                              ? "border-destructive-border bg-destructive-soft text-destructive"
                              : "border-border bg-surface-hover text-muted"
                        }`}
                      >
                        {String((c as Record<string, unknown>).extraction_status || (c.provider ? "Provider Default" : "Not Configured"))}
                      </span>
                      {((c as Record<string, unknown>).extraction as Record<string, unknown> | undefined)?.version ? (
                        <span className="font-mono text-[10px] text-faint">
                          v{String(((c as Record<string, unknown>).extraction as Record<string, unknown>).version)}
                        </span>
                      ) : null}
                      {(() => {
                        const m = findVaultMatch(c.name, c.careers_url).cred;
                        if (!m) return null;
                        return (
                          <span
                            title={m.hasSession ? `Session aktif (${m.healthStatus})` : `Belum ada session (${m.healthStatus})`}
                            className={cn(
                              "inline-flex rounded border px-1.5 py-0.5 text-[10px] font-medium",
                              m.hasSession
                                ? "border-success-border bg-success-soft text-success"
                                : "border-warning-border bg-warning-soft text-warning",
                            )}
                          >
                            {m.hasSession ? "Login · Session" : "Login"}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleCompany(c)}
                      title={c.enabled ? "Pause portal" : "Aktifkan portal"}
                      aria-label={c.enabled ? `Pause ${c.name}` : `Aktifkan ${c.name}`}
                      className="rounded-md p-1.5 text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                    >
                      <Power className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExtractionTarget({
                          id: String((c as Record<string, unknown>).id || c.name),
                          name: c.name,
                          careers_url: c.careers_url || "",
                          provider: c.provider,
                          extraction: (c as Record<string, unknown>).extraction as Record<string, unknown> | undefined,
                        })
                      }
                      title="Configure Extraction"
                      aria-label={`Configure extraction schema for ${c.name}`}
                      className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:border-brand/40 hover:bg-brand-soft hover:text-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                    >
                      <Wrench className="size-3" /> Schema
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      title="Edit portal"
                      aria-label={`Edit ${c.name}`}
                      className="rounded-md p-1.5 text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteCompany(c)}
                      title="Hapus portal"
                      aria-label={`Hapus ${c.name}`}
                      className="rounded-md p-1.5 text-muted transition-colors hover:bg-destructive-soft hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/40"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="rounded-md border border-border bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Cari &amp; Tambah Portal Otomatis (AI)</h2>
            <p className="mt-0.5 text-xs text-muted">
              AI mencari portal karier perusahaan terbaru sesuai settingan Lokasi yang Dikunci &amp; Filter Role di atas, lalu otomatis menambahkannya ke daftar portal Anda.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-faint">Model AI:</span>
            <PromptPipelinePicker slot="portal_scan" compact />
            <AiModelPicker featureKey="portals-scan" compact />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={scanFocus}
            onChange={(e) => setScanFocus(e.target.value)}
            placeholder="Fokus tambahan (opsional), misal: fintech Indonesia, startup AI, manufaktur..."
            className="min-w-[220px] flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground placeholder:text-faint focus:border-brand focus:outline-none"
          />
          <button
            type="button"
            disabled={scanningPortals}
            onClick={runPortalScan}
            className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-1.5 text-xs font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-50"
          >
            {scanningPortals ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
            {scanningPortals ? "Mencari portal..." : "Scan & Tambah Portal"}
          </button>
        </div>

        {scanError && (
          <p className="mt-3 rounded-md border border-destructive-border bg-destructive-soft px-3 py-2 text-xs text-destructive">
            {scanError}
          </p>
        )}

        {scanResult && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-success-border bg-success-soft px-3 py-2 text-xs">
              <span className="font-medium text-success">
                {scanResult.addedCount > 0
                  ? `${scanResult.addedCount} portal baru ditemukan dan otomatis ditambahkan ke daftar.`
                  : "Tidak ada portal baru yang ditambahkan (sudah ada di daftar atau URL tidak aktif)."}
              </span>
              {scanResult.addedCount > 0 && (
                <Link href="/explore?preset=my-portals" className="inline-flex items-center gap-1 font-medium text-brand-text hover:underline">
                  Lanjut Explore Lowongan <ArrowRight className="size-3" />
                </Link>
              )}
            </div>

            {scanResult.addedPortals.length > 0 && (
              <ul className="divide-y divide-border overflow-hidden rounded-md border border-border bg-background">
                {scanResult.addedPortals.map((ap) => (
                  <li key={ap.careers_url} className="flex flex-wrap items-center gap-3 px-3.5 py-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-foreground">{ap.name}</span>
                        {ap.provider && (
                          <span className="rounded bg-surface-hover px-1.5 py-0.5 font-mono text-[10px] text-muted">
                            {ap.provider}
                          </span>
                        )}
                        <span className="rounded bg-success-soft px-1.5 py-0.5 font-mono text-[10px] text-success">
                          {ap.httpStatus ? `HTTP ${ap.httpStatus}` : "aktif"}
                        </span>
                      </div>
                      <p className="truncate font-mono text-[11px] text-faint">{ap.careers_url}</p>
                      {ap.reason && <p className="mt-0.5 text-[11px] text-muted">{ap.reason}</p>}
                    </div>
                    <a
                      href={ap.careers_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px] text-muted hover:text-foreground"
                    >
                      Buka <ExternalLink className="size-3" />
                    </a>
                  </li>
                ))}
              </ul>
            )}

            {scanResult.aiSummary && (
              <div className="rounded-md border border-border bg-background p-3.5">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">Info Portal Terbaru ({scanResult.today})</span>
                  {scanResult.usage && (
                    <span className="font-mono text-[10px] text-faint">
                      {scanResult.usage.provider}/{scanResult.usage.model} · {scanResult.usage.totalTokens.toLocaleString("id-ID")} token
                    </span>
                  )}
                </div>
                <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted">{scanResult.aiSummary}</p>
              </div>
            )}

            {scanResult.rejectedPortals.length > 0 && (
              <p className="text-[11px] text-faint">
                Dilewati ({scanResult.rejectedPortals.length} URL tidak merespons): {scanResult.rejectedPortals.map((r) => r.name).join(", ")}
              </p>
            )}
          </div>
        )}
      </div>

      {res && !res.available && !res.error && (
        <p className="rounded-md border border-dashed border-border bg-surface p-4 text-sm text-muted">
          {rich(t("<code>verify-portals.mjs</code> not found - this needs a complete career-ops checkout (the web orchestrates the core's validator)."), {
            code: (c) => <code className="text-foreground">{c}</code>,
          })}
        </p>
      )}
      {res && !res.available && res.error && (
        <p className="rounded-md border border-destructive-border bg-destructive-soft p-4 text-sm text-muted">
          {rich(t("<b>The portal check did not finish</b> - no portal was verified, so none is shown as healthy. Try again, or run <code>node verify-portals.mjs</code> to see why."), {
            b: (c) => <span className="font-medium text-destructive">{c}</span>,
            code: (c) => <code className="text-foreground">{c}</code>,
          })}{" "}
          <code className="break-all font-mono text-xs text-faint">{res.error}</code>
        </p>
      )}

      {res && res.configured && (
        <div className="mt-5">
          <p className="text-sm text-muted">
            {rich(t("{live} live · {broken} broken · {total} tracked"), {
              live: <span className="tabular-nums text-success">{liveN}</span>,
              broken: <span className="tabular-nums text-destructive">{broken.length}</span>,
              total: <span className="tabular-nums">{companies.length}</span>,
            })}
          </p>
          {broken.length > 0 && (
            <div className="mt-3 rounded-md border border-destructive-border bg-destructive-soft px-4 py-3 text-sm">
              <span className="font-medium text-destructive">
                {t.n(broken.length, "{n} company silently drops from every scan", "{n} companies silently drop from every scan")}
              </span>{" "}
              <span className="text-muted">
                {rich(t("- tautan karier rusak. Perbarui tautan karier di konfigurasi portal (or ask the assistant to repair them)."), {
                  code: (c) => <code>{c}</code>,
                  code2: (c) => <code>{c}</code>,
                })}
              </span>
            </div>
          )}
          <ul className="mt-4 divide-y divide-border overflow-hidden rounded-md border border-border bg-surface">
            {sorted.map((c) => {
              const tone = TONE[c.status] ?? TONE.skipped;
              return (
                <li key={c.name} className="flex items-center gap-3 px-4 py-2.5">
                  <CompanyLogo name={c.name} size={20} />
                  <span className={cn("size-1.5 shrink-0 rounded-full", tone.dot)} />
                  <span className="shrink-0 text-sm font-medium">{c.name}</span>
                  <span className="truncate font-mono text-xs text-faint">{c.detail}</span>
                  <div className="ml-auto flex shrink-0 items-center gap-2">
                    {c.status === "broken" && (
                      <FixAffordance
                        company={c.name}
                        job={fixByCompany.get(c.name)}
                        onFix={() =>
                          startJob({
                            title: t("Fix · {company}", { company: c.name }),
                            subtitle: t("repair portal slug"),
                            kind: "fix-portal",
                            input: c.name,
                            page: "/portals",
                          })
                        }
                      />
                    )}
                    <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", tone.chip)}>
                      {portalStatusLabel(t, c.status)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        labelledBy="portal-modal-title"
        panelClassName="w-full max-w-md rounded-md border border-border bg-surface p-5"
      >
        <h3 id="portal-modal-title" className="text-base font-semibold text-foreground">
          {editIndex === null ? "Tambah Portal Perusahaan" : "Edit Portal Perusahaan"}
        </h3>
        <p className="mt-1 text-xs text-muted">
          Masukkan URL halaman karier perusahaan yang ingin dipantau dan di-scan.
        </p>
        <form onSubmit={saveCompany} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-foreground">Nama Perusahaan</label>
            <input
              type="text"
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="Contoh: GoTo, Traveloka, Stripe"
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-brand focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-foreground">Careers URL</label>
            <input
              type="url"
              required
              value={formUrl}
              onChange={(e) => setFormUrl(e.target.value)}
              placeholder="https://boards.greenhouse.io/company atau https://company.com/careers"
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-brand focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-foreground">Provider ATS (Opsional)</label>
            <select
              value={formProvider}
              onChange={(e) => setFormProvider(e.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-brand focus:outline-none"
            >
              {PROVIDERS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={formEnabled}
              onChange={(e) => setFormEnabled(e.target.checked)}
              className="rounded border-border"
            />
            Aktifkan portal ini saat scan
          </label>
          <div className="rounded-md border border-border bg-background/60 p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={formAuthEnabled}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setFormAuthEnabled(next);
                    if (next && !formLoginUrl.trim() && formUrl.trim()) {
                      setFormLoginUrl(formUrl.trim());
                    }
                  }}
                  className="rounded border-border"
                />
                Memerlukan login / session (opsional)
              </label>
              {formAuthEnabled && formAuthStatus && (
                <span
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[10px] font-medium",
                    formAuthHasSession ? "bg-success-soft text-success" : "bg-warning-soft text-warning",
                  )}
                >
                  {formAuthHasSession ? `Session · ${formAuthStatus}` : formAuthStatus}
                </span>
              )}
            </div>
            {formAuthEnabled && (
              <div className="space-y-3 pt-1">
                <div>
                  <label className="block text-[11px] text-muted">Login URL (https://...)</label>
                  <input
                    type="url"
                    required={formAuthEnabled}
                    value={formLoginUrl}
                    onChange={(e) => setFormLoginUrl(e.target.value)}
                    placeholder="https://company.com/careers/login"
                    className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-brand focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-muted">Metode Auth</label>
                    <select
                      value={formAuthType}
                      onChange={(e) => setFormAuthType(e.target.value as VaultAuthType)}
                      className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground focus:border-brand focus:outline-none"
                    >
                      <option value="form_login">Form login</option>
                      <option value="cookie_import">Cookie import</option>
                      <option value="bearer_token">Bearer token</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-muted">Strategi</label>
                    <select
                      value={formAuthStrategy}
                      onChange={(e) => setFormAuthStrategy(e.target.value as VaultStrategy)}
                      className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground focus:border-brand focus:outline-none"
                    >
                      <option value="playwright_dom">Playwright DOM</option>
                      <option value="api_replay">API replay (low RAM)</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] text-muted">Username / Email</label>
                    <input
                      type="text"
                      value={formAuthUsername}
                      onChange={(e) => setFormAuthUsername(e.target.value)}
                      autoComplete="off"
                      className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-brand focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-muted">
                      {formAuthHasPassword ? "Password (kosongkan = tetap)" : "Password (terenkripsi)"}
                    </label>
                    <input
                      type="password"
                      value={formAuthPassword}
                      onChange={(e) => setFormAuthPassword(e.target.value)}
                      autoComplete="new-password"
                      className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-brand focus:outline-none"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-faint">
                  Tersimpan terenkripsi di kredensial portal. Nonaktifkan centang di atas lalu klik Simpan untuk menghapus kredensial.
                </p>
              </div>
            )}
          </div>
          {companyErr && <p className="text-xs text-destructive">{companyErr}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-md border border-border px-3 py-1.5 text-sm text-muted hover:text-foreground"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingCompany}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-1.5 text-sm font-medium text-brand-foreground hover:bg-brand-200 disabled:opacity-50"
            >
              {savingCompany && <Loader2 className="size-3.5 animate-spin" />}
              Simpan
            </button>
          </div>
        </form>
      </Modal>
      {analyzerOpen && (
        <UrlAnalysisWorkbench
          onClose={() => setAnalyzerOpen(false)}
          onUseDraft={(draft) => {
            setAnalyzerOpen(false);
            setDraftConfirm({
              name: draft.title || "",
              careers_url: draft.url,
              provider: "generic-web",
              requiresLogin: false,
              extraction: draft.extraction,
            });
          }}
        />
      )}
      {draftConfirm && (
        <Modal
          isOpen={true}
          onClose={() => setDraftConfirm(null)}
          labelledBy="draft-confirm-title"
          panelClassName="max-w-md w-full p-5"
        >
          <h3 id="draft-confirm-title" className="text-sm font-semibold text-foreground mb-3">
            Konfirmasi Draft Portal
          </h3>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const cleanName = draftConfirm.name.trim() || "Company Uncategorized";
              const cleanUrl = draftConfirm.careers_url.trim();
              if (!cleanUrl) return;
              const target = {
                id: `draft_${Date.now()}`,
                name: cleanName,
                careers_url: cleanUrl,
                provider: draftConfirm.provider || "generic-web",
                extraction: draftConfirm.extraction,
              };
              setDraftConfirm(null);
              setExtractionTarget(target);
            }}
          >
            <div>
              <label className="block text-xs font-medium text-foreground mb-1">Nama Perusahaan</label>
              <input
                type="text"
                required
                value={draftConfirm.name}
                onChange={(e) => setDraftConfirm({ ...draftConfirm, name: e.target.value })}
                placeholder="mis. PT Sayap Mas Utama"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-foreground mb-1">Careers URL</label>
              <input
                type="url"
                required
                value={draftConfirm.careers_url}
                onChange={(e) => setDraftConfirm({ ...draftConfirm, careers_url: e.target.value })}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-foreground mb-1">Provider</label>
              <select
                value={draftConfirm.provider}
                onChange={(e) => setDraftConfirm({ ...draftConfirm, provider: e.target.value })}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
              >
                <optgroup label="Custom Portal">
                  <option value="generic-web">Custom Portal (Extraction Schema / JSON-LD)</option>
                </optgroup>
                <optgroup label="Native ATS">
                  {ATS_PROVIDERS.map((p) => (
                    <option key={p.value} value={p.value}>{p.label}</option>
                  ))}
                </optgroup>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={draftConfirm.requiresLogin}
                onChange={(e) => setDraftConfirm({ ...draftConfirm, requiresLogin: e.target.checked })}
                className="rounded border-border"
              />
              Memerlukan login / session (tandai sebagai portal ber-login)
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDraftConfirm(null)}
                className="rounded-md border border-border px-3 py-1.5 text-xs text-foreground"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background"
              >
                Lanjut ke Schema Editor
              </button>
            </div>
          </form>
        </Modal>
      )}
      {extractionTarget && (
        <ExtractionSchemaEditor
          portal={extractionTarget}
          onClose={() => setExtractionTarget(null)}
          onSaved={(updated, savedPortalId) => {
            if (updated.length > 0) setCompaniesList(updated as WatchedCompany[]);
            if (savedPortalId && extractionTarget && savedPortalId !== extractionTarget.id) {
              setExtractionTarget({ ...extractionTarget, id: savedPortalId });
            }
          }}
        />
      )}
    </div>
  );
}

function FixAffordance({ company, job, onFix }: { company: string; job?: Job; onFix: () => void }) {
  const t = useT();
  if (job?.status === "running")
    return (
      <Link href={`/jobs/${job.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-brand-text">
        <Loader2 className="size-3 animate-spin" /> {t("Fixing…")}
      </Link>
    );
  if (job?.status === "done")
    return (
      <Link href={`/jobs/${job.id}`} className="text-xs font-medium text-success">
        {t("repaired · re-check")}
      </Link>
    );
  return (
    <button
      onClick={onFix}
      title={t("Have the agent repair {company}'s portal slug", { company })}
      className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted transition-colors hover:border-brand/40 hover:text-brand-text"
    >
      <Wrench className="size-3" /> {t("Fix")}
    </button>
  );
}
