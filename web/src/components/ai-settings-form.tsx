"use client";

import { formatDateTimeDisplay } from "@/lib/datetime-format";
import { useEffect, useState } from "react";
import { Activity, Check, Coins, Cpu, Terminal, KeyRound, Loader2, ExternalLink, Pencil, Plus, RefreshCw, Search, Trash2, Wallet } from "@/components/icons";
import { cn } from "@/lib/cn";
import { keepIfInstalled, pickDefaultInstalled } from "@/lib/cli-pick.mjs";
import { CONFIG_KEY as STORAGE_KEY, writeConfig } from "@/lib/config-events.mjs";
import { useT } from "@/components/i18n-provider";
import { QuotaConfigEditor, type QuotaConfigValue } from "@/components/providers/quota-config-editor";
import { ProviderQuotaCards, type ProviderQuotaCardItem } from "@/components/providers/provider-quota-cards";
import { alertError, confirmAction, toastSuccess } from "@/lib/swal";
import { rich } from "@/lib/i18n/rich";
import {
  invalidateModelsCache,
  SearchableModelSelect,
  type ModelItem,
} from "@/components/ai-model-picker";

type Cli = {
  id: string;
  name: string;
  run: string;
  url: string;
  installed: boolean;
  path: string | null;
};

type ProviderFormat = "openai-compatible" | "gemini" | "anthropic" | "openrouter";
type ProviderStatus = "active" | "draft";

type ProviderItem = {
  id: string;
  name: string;
  baseUrl: string;
  apiFormat: ProviderFormat;
  envKey: string;
  status: ProviderStatus;
  isBuiltIn?: boolean;
  notes?: string;
  useStream?: boolean;
  quotaConfig?: QuotaConfigValue;
};

type Mode = "cli" | "key";

export function AiSettingsForm() {
  const t = useT();
  const [mode, setMode] = useState<Mode>("cli");
  const [enableLocalAiEngine, setEnableLocalAiEngine] = useState(true);
  const [enableDirectAiApi, setEnableDirectAiApi] = useState(true);
  const [clis, setClis] = useState<Cli[] | null>(null);
  const [cliId, setCliId] = useState<string>("");
  const [directAiLabel, setDirectAiLabel] = useState<string | null>(null);
  const [envKeys, setEnvKeys] = useState<Record<string, { configured: boolean; masked: string }>>({});
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [savingKeys, setSavingKeys] = useState(false);
  const [keysSavedMsg, setKeysSavedMsg] = useState("");
  const [aiModelsList, setAiModelsList] = useState<ModelItem[]>([]);
  const [personalModels, setPersonalModels] = useState<ModelItem[]>([]);
  const [effectiveProviders, setEffectiveProviders] = useState<ProviderItem[]>([]);
  const [personalProviders, setPersonalProviders] = useState<ProviderItem[]>([]);
  const [newProv, setNewProv] = useState<{
    id: string;
    name: string;
    baseUrl: string;
    apiFormat: ProviderFormat;
    envKey: string;
    apiKey: string;
    status: ProviderStatus;
    useStream?: boolean;
    quotaConfig?: QuotaConfigValue;
  }>({
    id: "",
    name: "",
    baseUrl: "",
    apiFormat: "openai-compatible",
    envKey: "",
    apiKey: "",
    status: "active",
    useStream: false,
    quotaConfig: undefined,
  });
  const [editingProvId, setEditingProvId] = useState<string | null>(null);
  const [savingProv, setSavingProv] = useState(false);
  const [provMsg, setProvMsg] = useState("");
  const [refreshingModels, setRefreshingModels] = useState(false);
  const [adminDefaultLabel, setAdminDefaultLabel] = useState("");
  const [userAiProvider, setUserAiProvider] = useState("");
  const [userAiModel, setUserAiModel] = useState("");
  const [newModelProvider, setNewModelProvider] = useState("gemini");
  const [newModelId, setNewModelId] = useState("");
  const [newModelLabel, setNewModelLabel] = useState("");
  const [addingModel, setAddingModel] = useState(false);
  const [personalMsg, setPersonalMsg] = useState("");
  const [aiUsageInfo, setAiUsageInfo] = useState<{
    usage?: {
      totalTokens: number;
      inputTokens?: number;
      outputTokens?: number;
      totalUsd: number;
      totalIdr: number;
      requests: number;
      lastProvider?: string;
      lastModel?: string;
      byModel?: Array<{
        provider: string;
        model: string;
        totalTokens: number;
        inputTokens: number;
        outputTokens: number;
        totalUsd: number;
        totalIdr: number;
        requests: number;
        costSource?: "provider" | "estimated" | "unpriced";
        updatedAt?: string | null;
      }>;
    };
    openRouterCredits?: { remainingUsd: number; remainingIdr: number } | null;
    providerQuotas?: ProviderQuotaCardItem[];
    canRefresh?: boolean;
  } | null>(null);
  const [saved, setSaved] = useState(false);
  const [activeTab, setActiveTab] = useState<"usage" | "engine" | "custom">("usage");
  const [usageSearch, setUsageSearch] = useState("");
  const [usageProviderFilter, setUsageProviderFilter] = useState("ALL");
  const [usagePage, setUsagePage] = useState(1);
  const [usagePageSize, setUsagePageSize] = useState(10);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshingQuotas, setRefreshingQuotas] = useState(false);
  const [providerCaps, setProviderCaps] = useState({ read: false, create: false, delete: false, testQuota: false });
  const [modelCaps, setModelCaps] = useState({ read: false, create: false, delete: false });
  const [apiKeyCaps, setApiKeyCaps] = useState({ read: false, update: false });

  function refreshProviderQuotas() {
    setRefreshingQuotas(true);
    fetch("/api/ai-usage?refresh=1", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setAiUsageInfo(d);
      })
      .catch(() => {})
      .finally(() => setRefreshingQuotas(false));
  }

  function loadProviders() {
    fetch("/api/providers", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.effectiveProviders)) setEffectiveProviders(d.effectiveProviders);
        if (Array.isArray(d?.personalProviders)) setPersonalProviders(d.personalProviders);
        if (d?.capabilities) setProviderCaps({ read: Boolean(d.capabilities.read), create: Boolean(d.capabilities.create), delete: Boolean(d.capabilities.delete), testQuota: Boolean(d.capabilities.testQuota) });
      })
      .catch(() => {});
  }

  function loadModelsList(force = false) {
    if (force) setRefreshingModels(true);
    fetch(force ? "/api/models?refresh=1" : "/api/models", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.models)) setAiModelsList(d.models);
        if (Array.isArray(d?.personalModels)) setPersonalModels(d.personalModels);
        if (d?.capabilities) setModelCaps({ read: Boolean(d.capabilities.read), create: Boolean(d.capabilities.create), delete: Boolean(d.capabilities.delete) });
        if (d?.adminDefaultProvider && d?.adminDefaultModel) {
          setAdminDefaultLabel(`${d.adminDefaultProvider} / ${d.adminDefaultModel}`);
        } else if (d?.defaultProvider && d?.defaultModel) {
          setAdminDefaultLabel(`${d.defaultProvider} / ${d.defaultModel}`);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (force) setRefreshingModels(false);
      });
  }

  function refreshApiStatus(forceModels = false) {
    fetch("/api/assistant", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.directAiLabel === "string" && d.directAiLabel) {
          setDirectAiLabel(d.directAiLabel);
        } else {
          setDirectAiLabel(null);
        }
      })
      .catch(() => {});
    fetch("/api/ai-usage", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setAiUsageInfo(d);
      })
      .catch(() => {});
    loadProviders();
    loadModelsList(forceModels);
    fetch("/api/setup/apikeys", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.keys) setEnvKeys(d.keys);
        if (typeof d?.aiProvider === "string") setUserAiProvider(d.aiProvider);
        if (typeof d?.aiModel === "string") setUserAiModel(d.aiModel);
        if (d?.capabilities) setApiKeyCaps({ read: Boolean(d.capabilities.read), update: Boolean(d.capabilities.update) });
      })
      .catch(() => {});
  }

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const v = JSON.parse(raw);
        if (v.mode === "cli" || v.mode === "key") setMode(v.mode);
        if (v.cliId) setCliId(v.cliId);
      }
    } catch {}
    refreshApiStatus();
  }, []);

  useEffect(() => {
    fetch("/api/clis")
      .then((r) => r.json())
      .then((d) => {
        const localEnabled = typeof d.enableLocalAiEngine === "boolean" ? d.enableLocalAiEngine : true;
        const directEnabled = typeof d.enableDirectAiApi === "boolean" ? d.enableDirectAiApi : true;
        setEnableLocalAiEngine(localEnabled);
        setEnableDirectAiApi(directEnabled);
        const list: Cli[] = localEnabled ? (d.clis ?? []) : [];
        setClis(list);
        if (!localEnabled) {
          setMode("key");
          setCliId("direct-api");
        } else {
          if (!directEnabled) {
            setMode("cli");
          }
          setCliId((prev) => {
            if (prev === "direct-api" && directEnabled) return "direct-api";
            if (keepIfInstalled(prev, list)) return prev;
            return pickDefaultInstalled(list, typeof d.remembered === "string" ? d.remembered : null) ?? "";
          });
        }
      })
      .catch(() => setClis([]));
  }, []);

  async function saveApiKeys() {
    setSavingKeys(true);
    setKeysSavedMsg("");
    try {
      const payload: Record<string, string> = {
        aiProvider: userAiProvider,
        aiModel: userAiModel,
      };
      for (const [k, v] of Object.entries(keyDrafts)) {
        if (v.trim()) payload[k] = v.trim();
      }
      const res = await fetch("/api/setup/apikeys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setKeyDrafts({});
        invalidateModelsCache();
        refreshApiStatus(true);
        setKeysSavedMsg("API Keys & Model tersimpan.");
        toastSuccess("API Keys & Model tersimpan.");
      } else {
        const d = await res.json().catch(() => ({}));
        const errMsg = d.error || "Gagal menyimpan API Keys.";
        setKeysSavedMsg(errMsg);
        alertError("Gagal Menyimpan", errMsg);
      }
    } catch {
      setKeysSavedMsg("Gagal menghubungi server.");
      alertError("Gagal Menghubungi Server", "Tidak dapat terhubung ke server.");
    } finally {
      setSavingKeys(false);
    }
  }

  async function savePersonalProvider() {
    const id = (newProv.id || newProv.name).trim().toLowerCase().replace(/[^a-z0-9_-]/gi, "-");
    if (!id || !newProv.baseUrl.trim()) {
      setProvMsg("ID/Nama dan Base URL provider wajib diisi.");
      alertError("Validasi Gagal", "ID/Nama dan Base URL provider wajib diisi.");
      return;
    }
    setSavingProv(true);
    setProvMsg("");
    try {
      const res = await fetch("/api/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          name: newProv.name.trim() || id,
          baseUrl: newProv.baseUrl.trim(),
          apiFormat: newProv.apiFormat,
          envKey: newProv.envKey.trim(),
          status: newProv.status,
          useStream: Boolean(newProv.useStream),
          ...(newProv.quotaConfig ? { quotaConfig: newProv.quotaConfig } : {}),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = d.error || "Gagal menyimpan provider pribadi.";
        setProvMsg(errMsg);
        alertError("Gagal Menyimpan Provider", errMsg);
        return;
      }
      const savedProv = Array.isArray(d?.personalProviders)
        ? d.personalProviders.find((x: ProviderItem) => x.id === id)
        : null;
      const targetEnvKey = savedProv?.envKey || newProv.envKey.trim() || `AI_KEY_${id.replace(/[^a-z0-9]/gi, "_").toUpperCase()}`;
      if (newProv.apiKey.trim()) {
        await fetch("/api/setup/apikeys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [targetEnvKey]: newProv.apiKey.trim() }),
        });
      }
      setNewProv({ id: "", name: "", baseUrl: "", apiFormat: "openai-compatible", envKey: "", apiKey: "", status: "active", useStream: false, quotaConfig: undefined });
      setEditingProvId(null);
      invalidateModelsCache();
      refreshApiStatus(true);
      const okMsg = newProv.apiKey.trim() ? "Provider & API Key pribadi tersimpan." : "Provider pribadi disimpan (khusus akun ini).";
      setProvMsg(okMsg);
      toastSuccess(okMsg);
    } catch {
      setProvMsg("Gagal menghubungi server.");
    } finally {
      setSavingProv(false);
    }
  }

  async function togglePersonalProviderStatus(p: ProviderItem) {
    setProvMsg("");
    try {
      const res = await fetch("/api/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...p,
          status: p.status === "active" ? "draft" : "active",
        }),
      });
      if (res.ok) {
        invalidateModelsCache();
        refreshApiStatus(true);
      }
    } catch {}
  }

  async function deletePersonalProvider(id: string) {
    if (!(await confirmAction({ title: "Hapus Provider Pribadi?", text: `Hapus provider "${id}" dari akun Anda?`, confirmText: "Ya, Hapus", danger: true }))) return;
    setProvMsg("");
    try {
      const res = await fetch(`/api/providers?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) {
        invalidateModelsCache();
        refreshApiStatus(true);
        toastSuccess("Provider pribadi dihapus.");
      } else {
        const d = await res.json().catch(() => ({}));
        alertError("Gagal Menghapus Provider", d.error || "Terjadi kesalahan saat menghapus provider.");
      }
    } catch {
      alertError("Gagal Menghubungi Server", "Tidak dapat terhubung ke server.");
    }
  }

  async function addPersonalModel() {
    if (!newModelId.trim()) {
      setPersonalMsg("Model ID wajib diisi.");
      alertError("Validasi Gagal", "Model ID wajib diisi.");
      return;
    }
    setAddingModel(true);
    setPersonalMsg("");
    try {
      const res = await fetch("/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: newModelProvider,
          model: newModelId.trim(),
          label: newModelLabel.trim() || undefined,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = d.error || "Gagal menambah model pribadi.";
        setPersonalMsg(errMsg);
        alertError("Gagal Menambah Model", errMsg);
        return;
      }
      setNewModelId("");
      setNewModelLabel("");
      invalidateModelsCache();
      loadModelsList();
      setPersonalMsg("Model pribadi ditambahkan (khusus akun ini).");
      toastSuccess("Model pribadi ditambahkan.");
    } catch {
      setPersonalMsg("Gagal menghubungi server.");
    } finally {
      setAddingModel(false);
    }
  }

  async function deletePersonalModel(id: string) {
    if (!(await confirmAction({ title: "Hapus Model Pribadi?", text: `Hapus model "${id}" dari akun Anda?`, confirmText: "Ya, Hapus", danger: true }))) return;
    setPersonalMsg("");
    try {
      const res = await fetch(`/api/models?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) {
        invalidateModelsCache();
        loadModelsList();
        toastSuccess("Model pribadi dihapus.");
      } else {
        const d = await res.json().catch(() => ({}));
        alertError("Gagal Menghapus Model", d.error || "Terjadi kesalahan saat menghapus model.");
      }
    } catch {
      alertError("Gagal Menghubungi Server", "Tidak dapat terhubung ke server.");
    }
  }

  function save() {
    const effectiveMode: Mode = !enableLocalAiEngine ? "key" : !enableDirectAiApi ? "cli" : mode;
    const nextCliId = effectiveMode === "key" ? "direct-api" : cliId;
    let existing: Record<string, unknown> = {};
    try {
      existing = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch {}
    writeConfig(localStorage, window, {
      ...existing,
      mode: effectiveMode,
      cliId: nextCliId,
      provider: typeof existing.provider === "string" ? existing.provider : "anthropic",
      logos: typeof existing.logos === "boolean" ? existing.logos : true,
    });
    setSaved(true);
    toastSuccess("Pengaturan AI Engine tersimpan.");
    setTimeout(() => setSaved(false), 2000);
  }

  const installed = clis?.filter((c) => c.installed) ?? [];
  const activeProviders = effectiveProviders.filter((p) => p.status === "active");
  const fallbackProviders: ProviderItem[] =
    activeProviders.length > 0
      ? activeProviders
      : [
          { id: "gemini", name: "Google (Gemini)", baseUrl: "", apiFormat: "gemini", envKey: "GEMINI_API_KEY", status: "active" },
          { id: "anthropic", name: "Anthropic (Claude)", baseUrl: "", apiFormat: "anthropic", envKey: "ANTHROPIC_API_KEY", status: "active" },
          { id: "openai", name: "OpenAI", baseUrl: "", apiFormat: "openai-compatible", envKey: "OPENAI_API_KEY", status: "active" },
          { id: "openrouter", name: "OpenRouter", baseUrl: "", apiFormat: "openrouter", envKey: "OPENROUTER_API_KEY", status: "active" },
        ];
  const selectedModelValue =
    userAiProvider && userAiModel ? `${userAiProvider}::${userAiModel}` : "";

  const usageSummary = aiUsageInfo?.usage;
  const allModels = Array.isArray(usageSummary?.byModel) ? usageSummary.byModel : [];
  const usageProviders = Array.from(new Set(allModels.map((m) => m.provider).filter(Boolean)));
  const filteredModels = allModels.filter((m) => {
    if (usageProviderFilter !== "ALL" && m.provider !== usageProviderFilter) return false;
    if (usageSearch.trim()) {
      const q = usageSearch.trim().toLowerCase();
      return m.model.toLowerCase().includes(q) || m.provider.toLowerCase().includes(q);
    }
    return true;
  });
  const totalModelRows = filteredModels.length;
  const totalUsagePages = Math.max(1, Math.ceil(totalModelRows / usagePageSize));
  const safeUsagePage = Math.min(usagePage, totalUsagePages);
  const usageStartIdx = (safeUsagePage - 1) * usagePageSize;
  const pagedModels = filteredModels.slice(usageStartIdx, usageStartIdx + usagePageSize);

  async function handleRefreshAll() {
    setRefreshingAll(true);
    try {
      refreshApiStatus(true);
    } finally {
      setTimeout(() => setRefreshingAll(false), 500);
    }
  }

  const totalInOut = Math.max(1, (usageSummary?.inputTokens ?? 0) + (usageSummary?.outputTokens ?? 0));
  const inputSharePct = Math.round(((usageSummary?.inputTokens ?? 0) / totalInOut) * 100);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8 2xl:max-w-7xl">
      <div className="rounded-lg border border-border bg-surface p-4 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl tracking-tight text-landing sm:text-2xl">AI &amp; Usage</h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] font-medium text-muted">
                <span className={cn("size-1.5 rounded-full", mode === "key" ? "bg-emerald-500" : "bg-sky-500")} />
                {mode === "key" ? "Direct AI API" : "Local AI CLI"}
              </span>
            </div>
            <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted sm:text-sm">
              Pantau pemakaian token, status kuota provider real-time, atur engine AI, API key, serta provider dan model pribadi.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={refreshingAll}
            className="inline-flex w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground transition-colors hover:border-brand/40 hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            <RefreshCw className={cn("size-3.5", refreshingAll && "animate-spin")} />
            Refresh Data
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 sm:gap-4">
          <div className="rounded-md border border-border bg-background p-4 transition-colors hover:border-brand/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Total Token</span>
              <span className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-surface text-foreground">
                <Activity className="size-3.5" />
              </span>
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {(usageSummary?.totalTokens ?? 0).toLocaleString("id-ID")}
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
              <div className="h-full bg-brand/80 transition-all" style={{ width: `${(usageSummary?.totalTokens ?? 0) > 0 ? inputSharePct : 0}%` }} />
            </div>
            <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-faint">
              <span>In {(usageSummary?.inputTokens ?? 0).toLocaleString("id-ID")}</span>
              <span>Out {(usageSummary?.outputTokens ?? 0).toLocaleString("id-ID")}</span>
            </div>
          </div>

          <div className="rounded-md border border-border bg-background p-4 transition-colors hover:border-brand/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Estimasi Biaya</span>
              <span className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-surface text-foreground">
                <Coins className="size-3.5" />
              </span>
            </div>
            <div className="mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              ~Rp {Math.round(usageSummary?.totalIdr ?? 0).toLocaleString("id-ID")}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-1 font-mono text-[11px] tabular-nums text-muted">
              <span>${(usageSummary?.totalUsd ?? 0).toFixed(4)}</span>
              <span className="text-faint">{(usageSummary?.requests ?? 0).toLocaleString("id-ID")} req</span>
            </div>
          </div>

          <div className="rounded-md border border-border bg-background p-4 transition-colors hover:border-brand/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Model Terakhir</span>
              <span className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-surface text-foreground">
                <Cpu className="size-3.5" />
              </span>
            </div>
            <div className="mt-2 truncate font-mono text-sm font-semibold text-foreground sm:text-base" title={usageSummary?.lastModel || directAiLabel || "-"}>
              {usageSummary?.lastModel || directAiLabel || "Belum ada"}
            </div>
            <div className="mt-2 truncate text-[11px] text-faint">
              {usageSummary?.lastProvider ? `Provider: ${usageSummary.lastProvider}` : mode === "key" ? "Mode: Direct AI API" : "Mode: Local CLI"}
            </div>
          </div>

          <div className="rounded-md border border-border bg-background p-4 transition-colors hover:border-brand/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                {aiUsageInfo?.openRouterCredits ? "Kredit OpenRouter" : "Status Engine"}
              </span>
              <span className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-surface text-foreground">
                <Wallet className="size-3.5" />
              </span>
            </div>
            {aiUsageInfo?.openRouterCredits ? (
              <>
                <div className="mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums text-brand-text">
                  ${aiUsageInfo.openRouterCredits.remainingUsd.toFixed(4)}
                </div>
                <div className="mt-2 font-mono text-[11px] tabular-nums text-muted">
                  ~Rp {Math.round(aiUsageInfo.openRouterCredits.remainingIdr).toLocaleString("id-ID")}
                </div>
              </>
            ) : (
              <>
                <div className="mt-2 text-base font-semibold text-foreground">
                  {mode === "key" ? "Direct AI API" : "Local AI CLI"}
                </div>
                <div className="mt-2 truncate text-[11px] text-faint">
                  {directAiLabel || `${installed.length} CLI terdeteksi`}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-nowrap gap-1.5 overflow-x-auto border-b border-border pb-3 sm:flex-wrap">
        {[
          { id: "usage" as const, label: `Detail Pemakaian (${allModels.length} model)` },
          { id: "engine" as const, label: "Engine & API Keys" },
          ...(providerCaps.read || providerCaps.create || modelCaps.read || modelCaps.create
            ? [{ id: "custom" as const, label: "Provider & Model Pribadi" }]
            : []),
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            className={cn(
              "shrink-0 whitespace-nowrap cursor-pointer rounded-md border px-3.5 py-1.5 text-xs font-medium transition-colors",
              activeTab === item.id
                ? "border-brand/50 bg-brand-soft text-brand-text"
                : "border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {activeTab === "usage" && (
        <>
          <ProviderQuotaCards
            quotas={aiUsageInfo?.providerQuotas || []}
            byModel={aiUsageInfo?.usage?.byModel || []}
            canRefresh={Boolean(aiUsageInfo?.canRefresh)}
            refreshing={refreshingQuotas}
            onRefresh={refreshProviderQuotas}
          />
          <div className="mt-5 rounded-md border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Detail Pemakaian Akumulatif Per Model</h2>
              <p className="text-xs text-faint">
                Rincian token input, output, jumlah request, dan biaya (nominal provider atau estimasi prediktif).
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
              <div className="relative w-full sm:w-auto">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
                <input
                  type="search"
                  value={usageSearch}
                  onChange={(e) => {
                    setUsageSearch(e.target.value);
                    setUsagePage(1);
                  }}
                  placeholder="Cari model atau provider..."
                  className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-3 text-xs text-foreground outline-none focus:border-brand/50 sm:w-52"
                />
              </div>
              <select
                value={usageProviderFilter}
                onChange={(e) => {
                  setUsageProviderFilter(e.target.value);
                  setUsagePage(1);
                }}
                className="h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-brand/50"
              >
                <option value="ALL">Semua Provider</option>
                {usageProviders.map((prov) => (
                  <option key={prov} value={prov}>
                    {prov}
                  </option>
                ))}
              </select>
              <select
                value={usagePageSize}
                onChange={(e) => {
                  setUsagePageSize(Number(e.target.value));
                  setUsagePage(1);
                }}
                className="h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground outline-none focus:border-brand/50"
              >
                <option value={5}>5 / hal</option>
                <option value={10}>10 / hal</option>
                <option value={20}>20 / hal</option>
                <option value={50}>50 / hal</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-border bg-background text-[11px] uppercase tracking-wider text-faint">
                <tr>
                  <th className="px-4 py-2.5">Model</th>
                  <th className="px-3 py-2.5">Provider</th>
                  <th className="px-3 py-2.5 text-right">Req</th>
                  <th className="px-3 py-2.5 text-right">Input</th>
                  <th className="px-3 py-2.5 text-right">Output</th>
                  <th className="px-3 py-2.5 text-right">Total Token</th>
                  <th className="px-3 py-2.5 text-right">Biaya</th>
                  <th className="px-4 py-2.5 text-right">Terakhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {pagedModels.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-xs text-muted">
                      Belum ada catatan pemakaian per model yang cocok.
                    </td>
                  </tr>
                ) : (
                  pagedModels.map((m) => (
                    <tr key={`${m.provider}:${m.model}`} className="transition-colors hover:bg-surface-hover/50">
                      <td className="px-4 py-2.5 font-mono font-medium text-foreground">{m.model}</td>
                      <td className="px-3 py-2.5">
                        <span className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted">
                          {m.provider}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-muted">
                        {m.requests.toLocaleString("id-ID")}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-muted">
                        {m.inputTokens.toLocaleString("id-ID")}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-muted">
                        {m.outputTokens.toLocaleString("id-ID")}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-foreground">
                        {m.totalTokens.toLocaleString("id-ID")}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {m.costSource === "unpriced" && m.totalUsd === 0 ? (
                          <span className="text-[11px] text-faint">Belum ada tarif</span>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <span className="text-foreground">~Rp {Math.round(m.totalIdr).toLocaleString("id-ID")}</span>
                            <span className="text-[11px] text-muted">(${m.totalUsd.toFixed(4)})</span>
                            <span className="rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-faint">
                              {m.costSource === "provider" ? "Provider" : "Estimasi"}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[11px] text-faint">
                        {formatDateTimeDisplay(m.updatedAt, { showTzLabel: true })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted">
            <span>
              Menampilkan {totalModelRows === 0 ? 0 : usageStartIdx + 1}-{Math.min(usageStartIdx + usagePageSize, totalModelRows)} dari {totalModelRows} model (Hal {safeUsagePage} / {totalUsagePages})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safeUsagePage <= 1}
                onClick={() => setUsagePage((p) => Math.max(1, p - 1))}
                className="cursor-pointer rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={safeUsagePage >= totalUsagePages}
                onClick={() => setUsagePage((p) => Math.min(totalUsagePages, p + 1))}
                className="cursor-pointer rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                Berikutnya
              </button>
            </div>
          </div>
        </div>
        </>
      )}

      {activeTab === "engine" && (
        <div className="mt-5 space-y-5">
          {enableLocalAiEngine && enableDirectAiApi && (
            <div>
              <label className="mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-muted">
                {t("AI Engine")}
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <ModeCard
                  active={mode === "cli"}
                  onClick={() => setMode("cli")}
                  icon={Terminal}
                  title={t("Local AI Engine (CLI)")}
                  hint={installed.length > 0 ? `${installed.length} terdeteksi` : t("Belum terpasang")}
                />
                <ModeCard
                  active={mode === "key"}
                  onClick={() => {
                    setMode("key");
                    setCliId("direct-api");
                  }}
                  icon={KeyRound}
                  title={t("Direct AI API (ENV)")}
                  hint={directAiLabel ? `Aktif: ${directAiLabel}` : t("Belum ada key")}
                />
              </div>
            </div>
          )}

          {enableLocalAiEngine && mode === "cli" && (
            <div className="rounded-md border border-border bg-surface p-4">
              <p className="mb-1 text-sm text-muted">
                {t("career-ops uses an AI tool you already have - signed in, your own usage, nothing to paste.")}
              </p>
              <p className="mb-3 text-xs text-faint">
                {t("Works with Claude Code, Codex, OpenCode and more - free ones work great.")}
              </p>
              {clis === null ? (
                <div className="flex items-center gap-2 text-sm text-muted">
                  <Loader2 className="size-4 animate-spin" /> {t("Checking what's on your computer…")}
                </div>
              ) : (
                <div className="space-y-2">
                  {installed.length === 0 && (
                    <div className="mb-3 rounded-md border border-dashed border-border bg-background p-4 text-sm text-muted">
                      {rich(
                        t("No AI CLI found yet. Install one of the tools below (takes ~2 minutes), then refresh this page. {link}"),
                        {
                          link: (
                            <a href="https://claude.com/claude-code" target="_blank" rel="noreferrer" className="text-brand-text underline">
                              {t("Claude Code is our default.")}
                            </a>
                          ),
                        },
                      )}
                    </div>
                  )}
                  {clis.map((c) => {
                    const selected = c.id === cliId;
                    if (!c.installed) {
                      return (
                        <a
                          key={c.id}
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between gap-3 rounded-md border border-border bg-background px-4 py-3 text-sm transition-colors hover:bg-surface-hover"
                        >
                          <div>
                            <div className="font-medium text-foreground">{c.name}</div>
                            <div className="text-xs text-faint">{t("Not installed - click to install")}</div>
                          </div>
                          <ExternalLink className="size-4 text-muted" />
                        </a>
                      );
                    }
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={!c.installed}
                        onClick={() => setCliId(c.id)}
                        className={cn(
                          "flex w-full cursor-pointer items-center gap-3 rounded-md border px-4 py-3 text-left transition-colors",
                          selected
                            ? "border-brand/50 bg-brand-soft"
                            : "border-border bg-background hover:bg-surface-hover",
                        )}
                      >
                        <span className={cn("size-2.5 shrink-0 rounded-full", c.installed ? "bg-success" : "bg-muted/40")} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-foreground">{c.name}</span>
                          <span className="block truncate text-xs text-faint">{c.installed ? c.path : c.run}</span>
                        </span>
                        {selected && c.installed && <Check className="size-4 text-brand-text" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {(enableDirectAiApi && (mode === "key" || !enableLocalAiEngine)) && (
            <div className="space-y-4 rounded-md border border-border bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-medium text-foreground">Direct AI API (ENV / Per-User)</div>
                  <div className="text-xs text-faint">
                    {directAiLabel
                      ? `Provider aktif terdeteksi: ${directAiLabel}.`
                      : "Isi minimal satu API key untuk provider aktif di bawah ini."}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => loadModelsList(true)}
                  disabled={refreshingModels}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RefreshCw className={cn("size-3", refreshingModels && "animate-spin")} />
                  Deteksi Model
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {fallbackProviders.map((prov) => (
                  <div key={prov.envKey}>
                    <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-muted">
                      <span>
                        {prov.name} <span className="font-mono text-[10px] text-faint">({prov.envKey})</span>
                      </span>
                      {envKeys[prov.envKey]?.configured && (
                        <span className="text-success">Terpasang ({envKeys[prov.envKey].masked})</span>
                      )}
                    </label>
                    <input
                      type="password"
                      value={keyDrafts[prov.envKey] || ""}
                      onChange={(e) => setKeyDrafts((prev) => ({ ...prev, [prov.envKey]: e.target.value }))}
                      placeholder={envKeys[prov.envKey]?.configured ? "Isi untuk mengganti..." : "Tempel API key..."}
                      autoComplete="off"
                      className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs outline-none focus:border-brand/50"
                    />
                  </div>
                ))}
              </div>

              <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-muted">
                    Model AI Pilihan User (Cari &amp; Pilih)
                  </label>
                  <SearchableModelSelect
                    models={aiModelsList}
                    value={selectedModelValue}
                    onChange={(val) => {
                      if (!val) {
                        setUserAiProvider("");
                        setUserAiModel("");
                      } else {
                        const [p, ...rest] = val.split("::");
                        setUserAiProvider(p || "");
                        setUserAiModel(rest.join("::") || "");
                      }
                    }}
                    defaultOptionLabel={`Ikuti Default Admin ${adminDefaultLabel ? `(${adminDefaultLabel})` : ""}`}
                  />
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-muted">Provider Aktif</label>
                    <select
                      value={userAiProvider || fallbackProviders[0]?.id || "gemini"}
                      onChange={(e) => setUserAiProvider(e.target.value)}
                      className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-xs text-foreground outline-none focus:border-brand/50"
                    >
                      {fallbackProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.id}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-muted">Model ID Aktif</label>
                    <input
                      value={userAiModel}
                      onChange={(e) => setUserAiModel(e.target.value)}
                      placeholder="mis. gemini-2.5-flash"
                      className="w-full rounded-md border border-border bg-background px-2.5 py-2 font-mono text-xs text-foreground outline-none focus:border-brand/50"
                    />
                  </div>
                </div>
              </div>

              {apiKeyCaps.update && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={saveApiKeys}
                    disabled={savingKeys}
                    className="cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {savingKeys ? "Menyimpan..." : "Simpan API Keys & Model"}
                  </button>
                  {keysSavedMsg && <span className="text-xs text-muted">{keysSavedMsg}</span>}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={save}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-md bg-brand px-5 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200"
            >
              {saved ? <Check className="size-4" /> : null}
              {saved ? t("Saved") : "Save AI Engine"}
            </button>
          </div>
        </div>
      )}

      {activeTab === "custom" && (providerCaps.read || providerCaps.create || modelCaps.read || modelCaps.create) && (
        <div className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-2">
          {(providerCaps.read || providerCaps.create) && (
          <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-surface p-3.5 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-foreground">Provider AI Pribadi</div>
              <span className="rounded-full border border-border bg-background px-2 py-0.5 font-mono text-[10px] text-muted">
                {personalProviders.length} provider
              </span>
            </div>
            <p className="mt-0.5 text-xs text-faint">
              Tambahkan atau ubah custom provider URL khusus untuk akun Anda (Active/Draft).
            </p>
            {providerCaps.create && (
            <>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                value={newProv.id}
                disabled={Boolean(editingProvId)}
                onChange={(e) => setNewProv((prev) => ({ ...prev, id: e.target.value }))}
                placeholder="ID / Slug (mis. groq, deepseek)"
                className="w-full min-w-0 rounded-md border border-border bg-background px-2.5 py-2 font-mono text-xs text-foreground outline-none focus:border-brand/50 disabled:opacity-60"
              />
              <input
                value={newProv.name}
                onChange={(e) => setNewProv((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Nama Provider (mis. Groq Cloud)"
                className="w-full min-w-0 rounded-md border border-border bg-background px-2.5 py-2 text-xs text-foreground outline-none focus:border-brand/50"
              />
              <input
                value={newProv.baseUrl}
                onChange={(e) => setNewProv((prev) => ({ ...prev, baseUrl: e.target.value }))}
                placeholder="Base URL (https://api.groq.com/openai/v1)"
                className="w-full min-w-0 rounded-md border border-border bg-background px-2.5 py-2 font-mono text-xs text-foreground outline-none focus:border-brand/50 sm:col-span-2"
              />
              <select
                value={newProv.apiFormat}
                onChange={(e) => setNewProv((prev) => ({ ...prev, apiFormat: e.target.value as ProviderFormat }))}
                className="w-full min-w-0 rounded-md border border-border bg-background px-2.5 py-2 text-xs text-foreground outline-none focus:border-brand/50"
              >
                <option value="openai-compatible">openai-compatible</option>
                <option value="gemini">gemini</option>
                <option value="anthropic">anthropic</option>
                <option value="openrouter">openrouter</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-muted sm:col-span-2">
                <input
                  type="checkbox"
                  checked={Boolean(newProv.useStream)}
                  onChange={(e) => setNewProv((prev) => ({ ...prev, useStream: e.target.checked }))}
                  className="size-3.5 rounded border-border"
                />
                Streaming Response (stream: true)
              </label>
              <div className="flex min-w-0 flex-col gap-2 min-[420px]:flex-row">
                <input
                  type="password"
                  value={newProv.apiKey}
                  onChange={(e) => setNewProv((prev) => ({ ...prev, apiKey: e.target.value }))}
                  placeholder="API Key (opsional)"
                  autoComplete="off"
                  className="w-full min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 py-2 font-mono text-xs text-foreground outline-none focus:border-brand/50"
                />
                <select
                  value={newProv.status}
                  onChange={(e) => setNewProv((prev) => ({ ...prev, status: e.target.value as ProviderStatus }))}
                  className="w-full shrink-0 rounded-md border border-border bg-background px-2.5 py-2 text-xs text-foreground outline-none focus:border-brand/50 min-[420px]:w-24"
                >
                  <option value="active">Active</option>
                  <option value="draft">Draft</option>
                </select>
              </div>
              <input
                value={newProv.envKey}
                onChange={(e) => setNewProv((prev) => ({ ...prev, envKey: e.target.value }))}
                placeholder="Nama Var ENV (kosong = otomatis AI_KEY_...)"
                className="w-full min-w-0 rounded-md border border-border bg-background px-2.5 py-2 font-mono text-xs text-foreground outline-none focus:border-brand/50 sm:col-span-2"
              />
            </div>
            {providerCaps.testQuota && (
              <div className="mt-3">
                <QuotaConfigEditor
                  value={newProv.quotaConfig}
                  onChange={(next) => setNewProv((prev) => ({ ...prev, quotaConfig: next }))}
                  testEndpoint="/api/providers/test-quota"
                  envKey={newProv.envKey.trim() || (newProv.id.trim() ? `AI_KEY_${newProv.id.trim().replace(/[^a-z0-9]/gi, "_").toUpperCase()}` : undefined)}
                  inlineApiKey={newProv.apiKey.trim() || undefined}
                  canTest={providerCaps.testQuota}
                />
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={savePersonalProvider}
                disabled={savingProv}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingProv ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                {savingProv ? "Menyimpan..." : editingProvId ? "Update Provider Pribadi" : "Tambah Provider Pribadi"}
              </button>
              {editingProvId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingProvId(null);
                    setNewProv({ id: "", name: "", baseUrl: "", apiFormat: "openai-compatible", envKey: "", apiKey: "", status: "active", useStream: false, quotaConfig: undefined });
                  }}
                  className="cursor-pointer rounded-md border border-border px-2.5 py-1.5 text-xs text-muted hover:text-foreground"
                >
                  Batal
                </button>
              )}
              {provMsg && <span className="text-[11px] text-muted">{provMsg}</span>}
            </div>
            </>
            )}

            {personalProviders.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {personalProviders.map((p) => (
                  <div
                    key={p.id}
                    className="flex min-w-0 flex-col gap-2 overflow-hidden rounded-md border border-border bg-background px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-foreground">{p.name}</span>
                        <span className="font-mono text-[11px] text-faint">({p.id})</span>
                        {p.useStream && (
                          <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted">
                            Stream
                          </span>
                        )}
                        <span
                          className={cn(
                            "rounded border px-1.5 py-0.5 text-[10px]",
                            p.status === "active"
                              ? "border-brand/40 bg-brand-soft text-brand-text"
                              : "border-border text-faint",
                          )}
                        >
                          {p.status === "active" ? "Active" : "Draft"}
                        </span>
                      </div>
                      <div className="mt-0.5 break-all font-mono text-[11px] text-muted sm:truncate">
                        {p.baseUrl} | {p.apiFormat}{p.useStream ? " | stream" : ""} | {p.envKey}
                      </div>
                    </div>
                    {(providerCaps.create || providerCaps.delete) && (
                      <div className="flex items-center gap-1.5">
                        {providerCaps.create && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProvId(p.id);
                                setNewProv({
                                  id: p.id,
                                  name: p.name,
                                  baseUrl: p.baseUrl,
                                  apiFormat: p.apiFormat,
                                  envKey: p.envKey,
                                  apiKey: "",
                                  status: p.status,
                                  useStream: Boolean(p.useStream),
                                  quotaConfig: p.quotaConfig,
                                });
                              }}
                              className="cursor-pointer rounded border border-border px-2 py-1 text-[11px] text-muted hover:text-foreground"
                              title="Edit provider pribadi"
                            >
                              <Pencil className="size-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => togglePersonalProviderStatus(p)}
                              className="cursor-pointer rounded border border-border px-2 py-1 text-[11px] text-muted hover:text-foreground"
                            >
                              {p.status === "active" ? "Set Draft" : "Set Active"}
                            </button>
                          </>
                        )}
                        {providerCaps.delete && (
                          <button
                            type="button"
                            onClick={() => deletePersonalProvider(p.id)}
                            className="cursor-pointer rounded border border-border px-2 py-1 text-[11px] text-muted hover:text-destructive"
                            title="Hapus provider pribadi"
                          >
                            <Trash2 className="size-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          )}

          {(modelCaps.read || modelCaps.create) && (
          <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-surface p-3.5 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-foreground">Model Kustom Pribadi</div>
              <span className="rounded-full border border-border bg-background px-2 py-0.5 font-mono text-[10px] text-muted">
                {personalModels.length} model
              </span>
            </div>
            <p className="mt-0.5 text-xs text-faint">
              Model yang ditambahkan di sini hanya muncul di akun Anda dan tidak mengubah daftar model global.
            </p>
            {modelCaps.create && (
            <>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[140px_1fr]">
              <select
                value={newModelProvider}
                onChange={(e) => setNewModelProvider(e.target.value)}
                className="w-full min-w-0 rounded-md border border-border bg-background px-2.5 py-2 text-xs text-foreground outline-none focus:border-brand/50"
              >
                {fallbackProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id}
                  </option>
                ))}
              </select>
              <input
                value={newModelId}
                onChange={(e) => setNewModelId(e.target.value)}
                placeholder="Model ID (mis. gemini-3.6-flash)"
                className="w-full min-w-0 rounded-md border border-border bg-background px-2.5 py-2 font-mono text-xs text-foreground outline-none focus:border-brand/50"
              />
              <input
                value={newModelLabel}
                onChange={(e) => setNewModelLabel(e.target.value)}
                placeholder="Label opsional (mis. Gemini 3.6)"
                className="w-full min-w-0 rounded-md border border-border bg-background px-2.5 py-2 text-xs text-foreground outline-none focus:border-brand/50 sm:col-span-2"
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={addPersonalModel}
                disabled={addingModel}
                className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-brand/40 hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:py-1.5"
              >
                {addingModel ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                {addingModel ? "Menyimpan..." : "Tambah Model"}
              </button>
              {personalMsg && <span className="text-[11px] text-muted">{personalMsg}</span>}
            </div>
            </>
            )}
            <div className="mt-4">
              {personalModels.length === 0 ? (
                <div className="rounded-md border border-dashed border-border bg-background/50 px-3 py-6 text-center text-xs text-faint">
                  Belum ada model kustom pribadi yang ditambahkan.
                </div>
              ) : (
                <ul className="divide-y divide-border/70 overflow-hidden rounded-md border border-border bg-background">
                  {personalModels.map((m) => (
                    <li
                      key={m.id || `${m.provider}::${m.model}`}
                      className="flex min-w-0 items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-surface-hover/50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="shrink-0 rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted">
                            {m.provider}
                          </span>
                          <span className="break-all font-mono text-xs font-medium text-foreground sm:truncate" title={m.model}>
                            {m.model}
                          </span>
                        </div>
                        {m.label && m.label !== m.model && (
                          <div className="mt-0.5 truncate text-[11px] text-faint">{m.label}</div>
                        )}
                      </div>
                      {modelCaps.delete && (
                        <button
                          type="button"
                          onClick={() => deletePersonalModel(m.id || `${m.provider}::${m.model}`)}
                          className="shrink-0 cursor-pointer rounded-md border border-border p-1.5 text-muted transition-colors hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                          title="Hapus model pribadi"
                          aria-label={`Hapus model ${m.model}`}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          )}
        </div>
      )}
    </div>
  );
}

function ModeCard({
  active,
  onClick,
  icon: Icon,
  title,
  hint,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col gap-1.5 rounded-md border px-4 py-3 text-left transition-colors",
        active ? "border-brand/50 bg-brand-soft" : "border-border bg-surface hover:bg-surface-hover",
      )}
    >
      <Icon className={cn("size-4", active ? "text-brand-text" : "text-muted")} />
      <span className="text-sm font-medium text-foreground">{title}</span>
      <span className="text-xs text-faint">{hint}</span>
    </button>
  );
}
