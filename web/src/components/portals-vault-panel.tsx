"use client";

import { useCallback, useEffect, useState } from "react";

type WatchedPortalProp = {
  name: string;
  careers_url: string;
  provider: string;
  enabled: boolean;
};

type UserPortalItem = {
  id: string;
  portalKey: string;
  displayName: string;
  careersUrl: string;
  provider: string;
  enabled: boolean;
};

type PortalVaultItem = {
  userPortalId?: string | null;
  id: string;
  portalKey: string;
  displayName: string;
  loginUrl: string;
  exploreUrl: string;
  authType: "none" | "form_login" | "cookie_import" | "bearer_token";
  username: string;
  hasPassword: boolean;
  strategy: "api_replay" | "playwright_dom";
  titleKeywords: string[];
  locationKeywords: string[];
  healthStatus: "HEALTHY" | "STALE" | "NEEDS_REANALYZE" | "NEEDS_MANUAL_AUTH" | "DISABLED";
  enabled: boolean;
  exploreIntervalMinutes?: number;
  nextExploreAt?: number | null;
  hasSession: boolean;
  hasPreviousConfig: boolean;
  lastErrorType: string | null;
  lastErrorMessage: string | null;
  consecutiveFailures: number;
  cooldownUntil: number | null;
  jobsFoundLastRun: number;
  updatedAt: number;
};

type BackofficeConfig = {
  enabled: boolean;
  baseUrl: string;
  checkEndpoint: string;
  webhookUrl: string;
  hasApiToken: boolean;
  apiTokenMasked: string;
  hasCallbackToken: boolean;
  callbackTokenMasked: string;
  minScoreThreshold: number;
};

type VaultPermissions = {
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  canExecute: boolean;
};

type ProbeResult = {
  ok: boolean;
  status: "API_READY" | "HTML_READY" | "JS_RENDER_ONLY" | "NEEDS_AUTH" | "BLOCKED_BY_SITE" | "ERROR";
  portalKey: string;
  targetUrl: string;
  httpStatus: number | null;
  contentType: string;
  adapterUsed: string | null;
  jobsFound: number;
  samples: Array<{ title: string; applyUrl: string }>;
  recommendedStrategy: "api_replay" | "playwright_dom" | null;
  message: string;
};

function VaultIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <rect x="4" y="10" width="16" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
      <circle cx="12" cy="15" r="1" />
    </svg>
  );
}

function statusBadgeClasses(status: PortalVaultItem["healthStatus"]): string {
  switch (status) {
    case "HEALTHY":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
    case "NEEDS_MANUAL_AUTH":
      return "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300";
    case "NEEDS_REANALYZE":
      return "border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300";
    case "DISABLED":
      return "border-border bg-muted/40 text-muted";
    default:
      return "border-border bg-surface text-muted";
  }
}

export function PortalsVaultPanel({ watchedPortals = [] }: { watchedPortals?: WatchedPortalProp[] }) {
  const [portals, setPortals] = useState<PortalVaultItem[]>([]);
  const [userPortals, setUserPortals] = useState<UserPortalItem[]>([]);
  const [selectedUserPortalId, setSelectedUserPortalId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [permissions, setPermissions] = useState<VaultPermissions>({
    canRead: true,
    canCreate: true,
    canUpdate: true,
    canDelete: true,
    canExecute: true,
  });
  const [probeResults, setProbeResults] = useState<Record<string, ProbeResult>>({});
  const [editTargetId, setEditTargetId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editLoginUrl, setEditLoginUrl] = useState("");
  const [editExploreUrl, setEditExploreUrl] = useState("");
  const [editAuthType, setEditAuthType] = useState<PortalVaultItem["authType"]>("form_login");
  const [editStrategy, setEditStrategy] = useState<PortalVaultItem["strategy"]>("api_replay");
  const [editLoginUsername, setEditLoginUsername] = useState("");
  const [editLoginPassword, setEditLoginPassword] = useState("");
  const [editTitleKeywords, setEditTitleKeywords] = useState("");
  const [editLocationKeywords, setEditLocationKeywords] = useState("");
  const [editEnabled, setEditEnabled] = useState(true);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [portalKey, setPortalKey] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [loginUrl, setLoginUrl] = useState("");
  const [exploreUrl, setExploreUrl] = useState("");
  const [authType, setAuthType] = useState<PortalVaultItem["authType"]>("form_login");
  const [loginUsername, setLoginUsername] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [strategy, setStrategy] = useState<PortalVaultItem["strategy"]>("api_replay");
  const [titleKeywords, setTitleKeywords] = useState("");
  const [locationKeywords, setLocationKeywords] = useState("");
  const [exploreIntervalMinutes, setExploreIntervalMinutes] = useState("360");

  const [stateTargetId, setStateTargetId] = useState<string | null>(null);
  const [storageStateText, setStorageStateText] = useState("");

  const [boEnabled, setBoEnabled] = useState(false);
  const [boBaseUrl, setBoBaseUrl] = useState("");
  const [boCheckEndpoint, setBoCheckEndpoint] = useState("/api/job-applications/exists");
  const [boWebhookUrl, setBoWebhookUrl] = useState("");
  const [boApiToken, setBoApiToken] = useState("");
  const [boCallbackToken, setBoCallbackToken] = useState("");
  const [boMinScore, setBoMinScore] = useState("7.5");
  const [boMeta, setBoMeta] = useState<BackofficeConfig | null>(null);
  const [savingBo, setSavingBo] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, bRes] = await Promise.all([
        fetch("/api/portals/vault", { cache: "no-store" }),
        fetch("/api/portals/vault/backoffice-config", { cache: "no-store" }),
      ]);
      if (pRes.ok) {
        const pData = (await pRes.json()) as { portals?: PortalVaultItem[]; userPortals?: UserPortalItem[]; permissions?: VaultPermissions };
        setPortals(Array.isArray(pData.portals) ? pData.portals : []);
        if (pData.permissions && typeof pData.permissions === "object") {
          setPermissions(pData.permissions as VaultPermissions);
        }
        const ups = Array.isArray(pData.userPortals) ? pData.userPortals : [];
        setUserPortals(ups);
        if (ups.length > 0 && !selectedUserPortalId) {
          setSelectedUserPortalId(ups[0].id);
          setPortalKey(ups[0].portalKey);
          setDisplayName(ups[0].displayName);
          if (!exploreUrl && ups[0].careersUrl) setExploreUrl(ups[0].careersUrl);
        }
      }
      if (bRes.ok) {
        const bData = (await bRes.json()) as { config?: BackofficeConfig };
        if (bData.config) {
          setBoMeta(bData.config);
          setBoEnabled(Boolean(bData.config.enabled));
          setBoBaseUrl(bData.config.baseUrl || "");
          setBoCheckEndpoint(bData.config.checkEndpoint || "/api/job-applications/exists");
          setBoWebhookUrl(bData.config.webhookUrl || "");
          setBoMinScore(String(bData.config.minScoreThreshold ?? 7.5));
        }
      }
    } catch {
      setMessage({ type: "err", text: "Failed to load portal vault configuration." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreatePortal(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setBusyId("create");
    try {
      const res = await fetch("/api/portals/vault", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          userPortalId: selectedUserPortalId,
          displayName,
          loginUrl,
          exploreUrl,
          authType,
          loginUsername,
          loginPassword,
          strategy,
          titleKeywords: titleKeywords.split(",").map((s) => s.trim()).filter(Boolean),
          locationKeywords: locationKeywords.split(",").map((s) => s.trim()).filter(Boolean),
          exploreIntervalMinutes: Number(exploreIntervalMinutes) || 360,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setMessage({ type: "err", text: data.error || "Failed to save portal credential." });
        return;
      }
      setPortalKey("");
      setDisplayName("");
      setLoginUrl("");
      setExploreUrl("");
      setLoginUsername("");
      setLoginPassword("");
      setTitleKeywords("");
      setLocationKeywords("");
      setMessage({ type: "ok", text: "Portal credential saved." });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  }

  async function handleAction(id: string, action: string, extra: Record<string, unknown> = {}) {
    setMessage(null);
    setBusyId(`${id}:${action}`);
    try {
      const res = await fetch(`/api/portals/vault/${id}/action`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setMessage({ type: "err", text: String(data.errorMessage || data.error || `Action ${action} failed.`) });
      } else if (action === "explore" || action === "analyze") {
        setMessage({
          type: "ok",
          text: `${action} selesai: ditemukan ${String(data.extractedCount ?? 0)}, masuk antrian evaluate ${String(data.queuedForEvaluation ?? 0)}, duplikat internal ${String(data.skippedInternalDedup ?? 0)}, duplikat backoffice ${String(data.skippedBackofficeDedup ?? 0)}.`,
        });
      } else {
        setMessage({ type: "ok", text: `Action ${action} completed.` });
        if (action === "import_storage_state") {
          setStateTargetId(null);
          setStorageStateText("");
        }
      }
      await loadAll();
    } finally {
      setBusyId(null);
    }
  }

  function startEdit(item: PortalVaultItem) {
    setEditTargetId(editTargetId === item.id ? null : item.id);
    setEditDisplayName(item.displayName);
    setEditLoginUrl(item.loginUrl);
    setEditExploreUrl(item.exploreUrl);
    setEditAuthType(item.authType);
    setEditStrategy(item.strategy);
    setEditLoginUsername(item.username || "");
    setEditLoginPassword("");
    setEditTitleKeywords(Array.isArray(item.titleKeywords) ? item.titleKeywords.join(", ") : "");
    setEditLocationKeywords(Array.isArray(item.locationKeywords) ? item.locationKeywords.join(", ") : "");
    setEditEnabled(item.enabled);
  }

  async function handleSaveEdit(e: React.FormEvent, id: string) {
    e.preventDefault();
    setBusyId(`edit:${id}`);
    setMessage(null);
    try {
      const payload: Record<string, unknown> = {
        displayName: editDisplayName.trim(),
        loginUrl: editLoginUrl.trim(),
        exploreUrl: editExploreUrl.trim(),
        authType: editAuthType,
        strategy: editStrategy,
        loginUsername: editLoginUsername.trim(),
        titleKeywords: editTitleKeywords.split(",").map((s) => s.trim()).filter(Boolean),
        locationKeywords: editLocationKeywords.split(",").map((s) => s.trim()).filter(Boolean),
        enabled: editEnabled,
      };
      if (editLoginPassword.trim()) payload.loginPassword = editLoginPassword;
      const res = await fetch(`/api/portals/vault/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update portal");
      setMessage({ type: "ok", text: `Updated portal ${data.portal?.displayName || "config"}.` });
      setEditTargetId(null);
      setEditLoginPassword("");
      await loadAll();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Failed to update portal" });
    } finally {
      setBusyId(null);
    }
  }

  async function handleProbe(id: string) {
    setBusyId(`probe:${id}`);
    setMessage(null);
    try {
      const res = await fetch(`/api/portals/vault/${id}/action`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "probe" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Probe failed");
      setProbeResults((prev) => ({ ...prev, [id]: data as ProbeResult }));
      setMessage({
        type: data.ok ? "ok" : "err",
        text: `Probe ${data.status}: ${data.message}`,
      });
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Probe failed" });
    } finally {
      setBusyId(null);
    }
  }

  async function handleApplyStrategy(id: string, strategy: "api_replay" | "playwright_dom") {
    setBusyId(`strategy:${id}`);
    setMessage(null);
    try {
      const res = await fetch(`/api/portals/vault/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ strategy }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to apply strategy");
      setMessage({ type: "ok", text: `Strategy updated to ${strategy}.` });
      await loadAll();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Failed to apply strategy" });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    setMessage(null);
    setBusyId(`${id}:delete`);
    try {
      const res = await fetch(`/api/portals/vault/${id}`, { method: "DELETE" });
      if (!res.ok) {
        setMessage({ type: "err", text: "Failed to delete portal credential." });
        return;
      }
      setMessage({ type: "ok", text: "Portal credential deleted." });
      await loadAll();
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveBackoffice(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setSavingBo(true);
    try {
      const body: Record<string, unknown> = {
        enabled: boEnabled,
        baseUrl: boBaseUrl,
        checkEndpoint: boCheckEndpoint,
        webhookUrl: boWebhookUrl,
        minScoreThreshold: Number(boMinScore),
      };
      if (boApiToken.trim()) body.apiToken = boApiToken.trim();
      if (boCallbackToken.trim()) body.callbackToken = boCallbackToken.trim();
      const res = await fetch("/api/portals/vault/backoffice-config", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; config?: BackofficeConfig };
      if (!res.ok) {
        setMessage({ type: "err", text: data.error || "Failed to save external backoffice configuration." });
        return;
      }
      if (data.config) setBoMeta(data.config);
      setBoApiToken("");
      setBoCallbackToken("");
      setMessage({ type: "ok", text: "External backoffice configuration saved." });
    } finally {
      setSavingBo(false);
    }
  }

  return (
    <section className="mt-10 border-t border-border pt-8">
      <div className="flex items-center gap-2">
        <VaultIcon />
        <h2 className="text-lg font-medium tracking-tight text-landing">Portal vault and autonomous explorer</h2>
      </div>
      <p className="mt-1 text-sm text-muted">
        Config only: encrypted credentials, session caching, deduplication, and optional external backoffice sync. Manage schedules and run scans from{" "}
        <a href="/scheduled-scans" className="underline underline-offset-2 text-landing hover:text-brand-text">
          Scheduled Scans
        </a>
        .
      </p>

      {message && (
        <div
          role={message.type === "err" ? "alert" : "status"}
          className={`mt-4 rounded-md border px-3 py-2 text-sm break-words ${
            message.type === "err"
              ? "border-destructive-border bg-destructive-soft text-destructive"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          }`}
        >
          {message.text}
        </div>
      )}

      <form onSubmit={handleSaveBackoffice} className="mt-6 rounded-md border border-border bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-landing">External backoffice sync (dipindahkan ke Webhook Profiles)</h3>
            <p className="text-xs text-muted">Konfigurasi webhook, token callback, dan dedup kini satu pintu di <strong>Webhook Profiles</strong> (Scheduled Scans). Portal Vault memakai profil webhook aktif secara otomatis.</p>
          </div>
          <label className="flex shrink-0 items-center gap-2 text-xs text-landing">
            <input
              type="checkbox"
              checked={boEnabled}
              onChange={(e) => setBoEnabled(e.target.checked)}
              className="rounded border-border"
            />
            Enabled
          </label>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            type="url"
            value={boBaseUrl}
            onChange={(e) => setBoBaseUrl(e.target.value)}
            placeholder="https://backoffice.example.com"
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          />
          <input
            type="text"
            value={boCheckEndpoint}
            onChange={(e) => setBoCheckEndpoint(e.target.value)}
            placeholder="/api/job-applications/exists"
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          />
          <input
            type="url"
            value={boWebhookUrl}
            onChange={(e) => setBoWebhookUrl(e.target.value)}
            placeholder="https://backoffice.example.com/api/webhook/career-ops"
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing sm:col-span-2"
          />
          <input
            type="password"
            value={boApiToken}
            onChange={(e) => setBoApiToken(e.target.value)}
            placeholder={boMeta?.hasApiToken ? `API token (${boMeta.apiTokenMasked})` : "API bearer token (optional)"}
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          />
          <input
            type="password"
            value={boCallbackToken}
            onChange={(e) => setBoCallbackToken(e.target.value)}
            placeholder={boMeta?.hasCallbackToken ? `Callback token (${boMeta.callbackTokenMasked})` : "Callback token (optional)"}
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          />
          <div className="flex items-center gap-2">
            <label htmlFor="bo-min-score" className="shrink-0 text-xs text-muted">Min score (0-5)</label>
            <input
              id="bo-min-score"
              type="number"
              min="0"
              max="5"
              step="0.1"
              value={boMinScore}
              disabled
              onChange={(e) => setBoMinScore(e.target.value)}
              className="w-24 rounded border border-border bg-background px-3 py-1.5 text-sm text-landing opacity-60"
            />
          </div>
          <div className="flex sm:justify-end">
            <button
              type="submit"
              disabled
              className="rounded border border-border bg-background px-3 py-1.5 text-xs font-medium text-landing opacity-50"
            >
              Dipindah ke Webhook Profiles
            </button>
          </div>
        </div>
      </form>

      <form onSubmit={handleCreatePortal} className="mt-6 rounded-md border border-border bg-surface p-4">
        <h3 className="text-sm font-medium text-landing">Add portal credential (login-required only)</h3>
        <p className="mt-1 text-xs text-muted">Khusus untuk portal yang mewajibkan login akun atau cache session cookie. Untuk portal publik (mis. Bosch, Indofood, Wings), gunakan daftar Portals dan Scheduled Scans.</p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            required
            value={selectedUserPortalId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedUserPortalId(id);
              const found = userPortals.find((u) => u.id === id);
              if (found) {
                setPortalKey(found.portalKey);
                setDisplayName(found.displayName);
                setExploreUrl(found.careersUrl || "");
              }
            }}
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing sm:col-span-2"
          >
            {userPortals.length === 0 ? (
              <option value="">
                {watchedPortals.length > 0 ? "Syncing tracked portals..." : "No tracked portals found in portals.yml"}
              </option>
            ) : (
              userPortals.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName} ({u.portalKey}){u.provider ? ` · ${u.provider}` : ""}{u.enabled ? "" : " · paused"}
                </option>
              ))
            )}
          </select>
          <input
            type="text"
            readOnly
            value={portalKey}
            placeholder="Linked portal key"
            className="min-w-0 rounded border border-border bg-muted/30 px-3 py-2 text-sm text-muted"
          />
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Display name"
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          />
          <input
            type="url"
            value={loginUrl}
            onChange={(e) => setLoginUrl(e.target.value)}
            placeholder="Login URL (https://...)"
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          />
          <input
            type="url"
            required
            value={exploreUrl}
            onChange={(e) => setExploreUrl(e.target.value)}
            placeholder="Explore API/URL (https://...)"
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          />
          <select
            value={authType}
            onChange={(e) => setAuthType(e.target.value as PortalVaultItem["authType"])}
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          >
            <option value="none">No login</option>
            <option value="form_login">Form login</option>
            <option value="cookie_import">Manual cookie / storageState</option>
            <option value="bearer_token">Bearer token</option>
          </select>
          <select
            value={strategy}
            onChange={(e) => setStrategy(e.target.value as PortalVaultItem["strategy"])}
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          >
            <option value="api_replay">API replay (low RAM)</option>
            <option value="playwright_dom">Playwright DOM fallback</option>
          </select>
          <input
            type="text"
            value={loginUsername}
            onChange={(e) => setLoginUsername(e.target.value)}
            placeholder="Account username / email"
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          />
          <input
            type="password"
            value={loginPassword}
            onChange={(e) => setLoginPassword(e.target.value)}
            placeholder="Account password (encrypted)"
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          />
          <input
            type="text"
            value={titleKeywords}
            onChange={(e) => setTitleKeywords(e.target.value)}
            placeholder="Title keywords (comma-separated)"
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          />
          <input
            type="text"
            value={locationKeywords}
            onChange={(e) => setLocationKeywords(e.target.value)}
            placeholder="Location keywords (comma-separated)"
            className="min-w-0 rounded border border-border bg-background px-3 py-2 text-sm text-landing"
          />
          <p className="text-xs text-faint sm:col-span-2">
            Scanning schedule is managed centrally in{" "}
            <a href="/scheduled-scans" className="underline underline-offset-2 text-muted hover:text-landing">
              Scheduled Scans
            </a>
            .
          </p>
        </div>
        <div className="mt-3 flex justify-end">
          <button
            type="submit"
            disabled={busyId === "create" || !permissions.canCreate}
            className="rounded border border-border bg-background px-3 py-1.5 text-xs font-medium text-landing hover:bg-muted/30 disabled:opacity-50"
          >
            {busyId === "create" ? "Saving..." : "Add portal"}
          </button>
        </div>
      </form>

      <div className="mt-6 space-y-3">
        {loading ? (
          <p className="text-sm text-muted">Loading portal vault...</p>
        ) : portals.length === 0 ? (
          <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted">
            No portal credentials configured yet.
          </p>
        ) : (
          portals.map((item) => (
            <div key={item.id} className="rounded-md border border-border bg-surface p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium text-landing">{item.displayName}</span>
                    <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[11px] text-muted">{item.portalKey}</span>
                    <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[11px] ${statusBadgeClasses(item.healthStatus)}`}>
                      {item.healthStatus}
                    </span>
                  </div>
                  <p className="mt-1 break-all text-xs text-muted">{item.exploreUrl}</p>
                  <p className="mt-1 text-xs text-faint">
                    Strategy: {item.strategy} · Schedule: Scheduled Scans · Last jobs: {item.jobsFoundLastRun} · Failures: {item.consecutiveFailures}
                    {item.hasSession ? " · Session cached" : " · No cached session"}
                  </p>
                  {item.lastErrorMessage && (
                    <p className="mt-1 break-words text-xs text-destructive">
                      {item.lastErrorType ? `${item.lastErrorType}: ` : ""}
                      {item.lastErrorMessage}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  {permissions.canExecute && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleProbe(item.id)}
                      className="rounded border border-border bg-background px-2.5 py-1 text-xs text-landing hover:bg-muted/30 disabled:opacity-50"
                    >
                      {busyId === `probe:${item.id}` ? "Probing..." : "Test & Detect"}
                    </button>
                  )}
                  {permissions.canExecute && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleAction(item.id, "explore")}
                      className="rounded border border-border bg-background px-2.5 py-1 text-xs text-landing hover:bg-muted/30 disabled:opacity-50"
                    >
                      Test scan
                    </button>
                  )}
                  {permissions.canExecute && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleAction(item.id, "analyze")}
                      className="rounded border border-border bg-background px-2.5 py-1 text-xs text-landing hover:bg-muted/30 disabled:opacity-50"
                    >
                      Analyze
                    </button>
                  )}
                  {permissions.canUpdate && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => startEdit(item)}
                      className="rounded border border-border bg-background px-2.5 py-1 text-xs text-landing hover:bg-muted/30 disabled:opacity-50"
                    >
                      {editTargetId === item.id ? "Close edit" : "Edit"}
                    </button>
                  )}
                  {permissions.canExecute && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => setStateTargetId(stateTargetId === item.id ? null : item.id)}
                      className="rounded border border-border bg-background px-2.5 py-1 text-xs text-landing hover:bg-muted/30 disabled:opacity-50"
                    >
                      Import state
                    </button>
                  )}
                  {permissions.canExecute && item.hasPreviousConfig && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleAction(item.id, "rollback")}
                      className="rounded border border-border bg-background px-2.5 py-1 text-xs text-landing hover:bg-muted/30 disabled:opacity-50"
                    >
                      Rollback
                    </button>
                  )}
                  {permissions.canDelete && (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => void handleDelete(item.id)}
                      className="rounded border border-destructive-border bg-destructive-soft px-2.5 py-1 text-xs text-destructive disabled:opacity-50"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>

              {probeResults[item.id] && (
                <div className="mt-3 rounded border border-border bg-background p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded border border-border px-1.5 py-0.5 font-mono text-[11px] text-landing">
                        {probeResults[item.id].status}
                      </span>
                      <span className="text-muted">
                        HTTP {probeResults[item.id].httpStatus ?? "-"} · Jobs: {probeResults[item.id].jobsFound}
                        {probeResults[item.id].adapterUsed ? ` · Adapter: ${probeResults[item.id].adapterUsed}` : ""}
                      </span>
                    </div>
                    {permissions.canUpdate &&
                      probeResults[item.id].recommendedStrategy &&
                      probeResults[item.id].recommendedStrategy !== item.strategy && (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          onClick={() => void handleApplyStrategy(item.id, probeResults[item.id].recommendedStrategy!)}
                          className="rounded border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-landing hover:bg-muted/30 disabled:opacity-50"
                        >
                          Apply {probeResults[item.id].recommendedStrategy}
                        </button>
                      )}
                  </div>
                  <p className="mt-1.5 text-muted">{probeResults[item.id].message}</p>
                  {probeResults[item.id].samples.length > 0 && (
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-faint">
                      {probeResults[item.id].samples.map((s, idx) => (
                        <li key={idx} className="truncate">
                          {s.title}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {editTargetId === item.id && permissions.canUpdate && (
                <form onSubmit={(e) => void handleSaveEdit(e, item.id)} className="mt-3 border-t border-border pt-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={editDisplayName}
                      onChange={(e) => setEditDisplayName(e.target.value)}
                      placeholder="Display name"
                      required
                      className="min-w-0 rounded border border-border bg-background px-3 py-1.5 text-xs text-landing"
                    />
                    <select
                      value={editStrategy}
                      onChange={(e) => setEditStrategy(e.target.value as PortalVaultItem["strategy"])}
                      className="min-w-0 rounded border border-border bg-background px-3 py-1.5 text-xs text-landing"
                    >
                      <option value="api_replay">api_replay</option>
                      <option value="playwright_dom">playwright_dom</option>
                    </select>
                    <input
                      type="url"
                      value={editLoginUrl}
                      onChange={(e) => setEditLoginUrl(e.target.value)}
                      placeholder="Login URL (optional)"
                      className="min-w-0 rounded border border-border bg-background px-3 py-1.5 text-xs text-landing"
                    />
                    <input
                      type="url"
                      value={editExploreUrl}
                      onChange={(e) => setEditExploreUrl(e.target.value)}
                      placeholder="Explore URL"
                      required
                      className="min-w-0 rounded border border-border bg-background px-3 py-1.5 text-xs text-landing"
                    />
                    <select
                      value={editAuthType}
                      onChange={(e) => setEditAuthType(e.target.value as PortalVaultItem["authType"])}
                      className="min-w-0 rounded border border-border bg-background px-3 py-1.5 text-xs text-landing"
                    >
                      <option value="form_login">form_login</option>
                      <option value="cookie_import">cookie_import</option>
                      <option value="bearer_token">bearer_token</option>
                      <option value="none">none</option>
                    </select>
                    <input
                      type="text"
                      value={editLoginUsername}
                      onChange={(e) => setEditLoginUsername(e.target.value)}
                      placeholder="Login username / email"
                      className="min-w-0 rounded border border-border bg-background px-3 py-1.5 text-xs text-landing"
                    />
                    <input
                      type="password"
                      value={editLoginPassword}
                      onChange={(e) => setEditLoginPassword(e.target.value)}
                      placeholder="New password (leave blank to keep)"
                      className="min-w-0 rounded border border-border bg-background px-3 py-1.5 text-xs text-landing sm:col-span-2"
                    />
                    <input
                      type="text"
                      value={editTitleKeywords}
                      onChange={(e) => setEditTitleKeywords(e.target.value)}
                      placeholder="Title keywords (comma-separated)"
                      className="min-w-0 rounded border border-border bg-background px-3 py-1.5 text-xs text-landing"
                    />
                    <input
                      type="text"
                      value={editLocationKeywords}
                      onChange={(e) => setEditLocationKeywords(e.target.value)}
                      placeholder="Location keywords (comma-separated)"
                      className="min-w-0 rounded border border-border bg-background px-3 py-1.5 text-xs text-landing"
                    />
                    <label className="flex items-center gap-2 text-xs text-landing sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={editEnabled}
                        onChange={(e) => setEditEnabled(e.target.checked)}
                        className="rounded border-border"
                      />
                      Enabled (included when Scheduled Scans runs)
                    </label>
                  </div>
                  <div className="mt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditTargetId(null)}
                      className="rounded border border-border bg-background px-3 py-1 text-xs text-muted hover:text-landing"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busyId === `edit:${item.id}`}
                      className="rounded border border-border bg-surface px-3 py-1 text-xs font-medium text-landing hover:bg-muted/30 disabled:opacity-50"
                    >
                      {busyId === `edit:${item.id}` ? "Saving..." : "Save changes"}
                    </button>
                  </div>
                </form>
              )}

              {stateTargetId === item.id && (
                <div className="mt-3 border-t border-border pt-3">
                  <textarea
                    rows={4}
                    value={storageStateText}
                    onChange={(e) => setStorageStateText(e.target.value)}
                    placeholder='Paste Playwright storageState JSON ({"cookies": [...], "origins": [...]})'
                    className="w-full rounded border border-border bg-background p-2 font-mono text-xs text-landing"
                  />
                  <div className="mt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setStateTargetId(null);
                        setStorageStateText("");
                      }}
                      className="rounded border border-border px-2.5 py-1 text-xs text-muted"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busyId !== null || !storageStateText.trim()}
                      onClick={() => void handleAction(item.id, "import_storage_state", { storageState: storageStateText })}
                      className="rounded border border-border bg-background px-2.5 py-1 text-xs font-medium text-landing disabled:opacity-50"
                    >
                      Save encrypted state
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
