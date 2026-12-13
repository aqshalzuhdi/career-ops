"use client";

import { useEffect, useState } from "react";
import { Check, Terminal, KeyRound, Loader2, ExternalLink } from "lucide-react";
import { cn } from "@/lib/cn";
import { keepIfInstalled, pickDefaultInstalled } from "@/lib/cli-pick.mjs";
import { CONFIG_KEY as STORAGE_KEY, writeConfig } from "@/lib/config-events.mjs";
import { useT } from "@/components/i18n-provider";
import { rich } from "@/lib/i18n/rich";

type Cli = {
  id: string;
  name: string;
  run: string;
  url: string;
  installed: boolean;
  path: string | null;
};

type Mode = "cli" | "key";

export function AiSettingsForm() {
  const t = useT();
  const [mode, setMode] = useState<Mode>("cli");
  const [clis, setClis] = useState<Cli[] | null>(null);
  const [cliId, setCliId] = useState<string>("");
  const [directAiLabel, setDirectAiLabel] = useState<string | null>(null);
  const [envKeys, setEnvKeys] = useState<Record<string, { configured: boolean; masked: string }>>({});
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [savingKeys, setSavingKeys] = useState(false);
  const [keysSavedMsg, setKeysSavedMsg] = useState("");
  const [aiModelsList, setAiModelsList] = useState<Array<{ id: string; provider: string; model: string; label?: string }>>([]);
  const [adminDefaultLabel, setAdminDefaultLabel] = useState("");
  const [userAiProvider, setUserAiProvider] = useState("");
  const [userAiModel, setUserAiModel] = useState("");
  const [aiUsageInfo, setAiUsageInfo] = useState<{
    usage?: { totalTokens: number; inputTokens?: number; outputTokens?: number; totalUsd: number; totalIdr: number; requests: number; lastModel?: string };
    openRouterCredits?: { remainingUsd: number; remainingIdr: number } | null;
  } | null>(null);
  const [saved, setSaved] = useState(false);

  function refreshApiStatus() {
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
    fetch("/api/models", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.models)) setAiModelsList(d.models);
        if (d?.defaultProvider && d?.defaultModel) {
          setAdminDefaultLabel(`${d.defaultProvider} / ${d.defaultModel}`);
        }
      })
      .catch(() => {});
    fetch("/api/setup/apikeys", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.keys) setEnvKeys(d.keys);
        if (typeof d?.aiProvider === "string") setUserAiProvider(d.aiProvider);
        if (typeof d?.aiModel === "string") setUserAiModel(d.aiModel);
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
        const list: Cli[] = d.clis ?? [];
        setClis(list);
        setCliId((prev) => {
          if (prev === "direct-api") return "direct-api";
          if (keepIfInstalled(prev, list)) return prev;
          return pickDefaultInstalled(list, typeof d.remembered === "string" ? d.remembered : null) ?? "";
        });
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
        refreshApiStatus();
        setKeysSavedMsg("API Keys & Model tersimpan.");
      } else {
        const d = await res.json().catch(() => ({}));
        setKeysSavedMsg(d.error || "Gagal menyimpan API Keys.");
      }
    } catch {
      setKeysSavedMsg("Gagal menghubungi server.");
    } finally {
      setSavingKeys(false);
    }
  }

  function save() {
    const nextCliId = mode === "key" ? "direct-api" : cliId;
    let existing: Record<string, unknown> = {};
    try {
      existing = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch {}
    writeConfig(localStorage, window, {
      ...existing,
      mode,
      cliId: nextCliId,
      provider: typeof existing.provider === "string" ? existing.provider : "anthropic",
      logos: typeof existing.logos === "boolean" ? existing.logos : true,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  const installed = clis?.filter((c) => c.installed) ?? [];

  return (
    <div className="mx-auto max-w-2xl px-6 py-10">
      <h1 className="font-display text-2xl tracking-tight text-landing">AI &amp; Usage</h1>
      <p className="mt-1 text-sm text-muted">
        Pilih engine AI, atur API key, pilih model default akun, dan pantau pemakaian token.
      </p>

      {aiUsageInfo?.usage && (aiUsageInfo.usage.requests > 0 || aiUsageInfo.openRouterCredits) && (
        <div className="mt-6 rounded-md border border-border bg-surface p-4 text-xs text-muted">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">Pemakaian Token &amp; Kredit</p>
          {aiUsageInfo.usage.requests > 0 && (
            <p>
              Total terpakai:{" "}
              <span className="font-mono font-semibold text-foreground">
                {aiUsageInfo.usage.totalTokens.toLocaleString("id-ID")} token
              </span>{" "}
              ({aiUsageInfo.usage.requests} request · ~Rp{" "}
              {Math.round(aiUsageInfo.usage.totalIdr).toLocaleString("id-ID")} / $
              {aiUsageInfo.usage.totalUsd.toFixed(4)})
              {aiUsageInfo.usage.lastModel ? ` · terakhir: ${aiUsageInfo.usage.lastModel}` : ""}
            </p>
          )}
          {aiUsageInfo.openRouterCredits && (
            <p className="mt-1.5">
              Sisa kredit OpenRouter:{" "}
              <span className="font-mono font-semibold text-brand-text">
                ${aiUsageInfo.openRouterCredits.remainingUsd.toFixed(4)} (~Rp{" "}
                {Math.round(aiUsageInfo.openRouterCredits.remainingIdr).toLocaleString("id-ID")})
              </span>
            </p>
          )}
        </div>
      )}

      <label className="mt-8 mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-muted">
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

      <div className="mt-6">
        {mode === "cli" && (
          <div>
            {clis === null ? (
              <div className="flex items-center gap-2 text-sm text-muted">
                <Loader2 className="size-4 animate-spin" /> {t("Checking what's on your computer…")}
              </div>
            ) : (
              <div className="space-y-2">
                {installed.length === 0 && (
                  <div className="mb-3 rounded-md border border-dashed border-border bg-surface p-4 text-sm text-muted">
                    {rich(t("No AI tool yet? Free options like <b>OpenCode</b> with Qwen or GLM work great."), {
                      b: (c) => <span className="text-foreground">{c}</span>,
                    })}{" "}
                    <a href="https://career-ops.org/docs/free-ai-engine" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-brand-text hover:underline">
                      {t("Get one free")} <ExternalLink className="size-3" />
                    </a>
                  </div>
                )}
                {clis.map((c) => {
                  const selected = c.id === cliId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={!c.installed}
                      onClick={() => c.installed && setCliId(c.id)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-md border px-4 py-3 text-left transition-colors",
                        !c.installed
                          ? "cursor-not-allowed border-border/50 bg-surface/50 opacity-60"
                          : selected
                            ? "border-brand/50 bg-brand-soft"
                            : "border-border bg-surface hover:bg-surface-hover",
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

        {mode === "key" && (
          <div className="space-y-4 rounded-md border border-border bg-surface p-4">
            <div>
              <div className="text-sm font-medium text-foreground">Direct AI API (ENV / Per-User)</div>
              <div className="text-xs text-faint">
                {directAiLabel
                  ? `Provider aktif terdeteksi: ${directAiLabel}. Klik Save Engine untuk menggunakannya.`
                  : "Isi minimal satu API key di bawah ini."}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {(["GEMINI_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY"] as const).map((k) => (
                <div key={k}>
                  <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-muted">
                    <span>{k}</span>
                    {envKeys[k]?.configured && <span className="text-success">Terpasang ({envKeys[k].masked})</span>}
                  </label>
                  <input
                    type="password"
                    value={keyDrafts[k] || ""}
                    onChange={(e) => setKeyDrafts((prev) => ({ ...prev, [k]: e.target.value }))}
                    placeholder={envKeys[k]?.configured ? "Isi untuk mengganti..." : "Tempel API key..."}
                    autoComplete="off"
                    className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs outline-none focus:border-brand/50"
                  />
                </div>
              ))}
            </div>
            <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted">Model AI Pilihan User</label>
                <select
                  value={
                    !userAiProvider && !userAiModel
                      ? "__default__"
                      : aiModelsList.some((m) => m.provider === userAiProvider && m.model === userAiModel)
                        ? `${userAiProvider}::${userAiModel}`
                        : "__custom__"
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "__default__") {
                      setUserAiProvider("");
                      setUserAiModel("");
                    } else if (v === "__custom__") {
                      if (!userAiProvider) setUserAiProvider("gemini");
                    } else {
                      const [p, ...rest] = v.split("::");
                      setUserAiProvider(p || "");
                      setUserAiModel(rest.join("::") || "");
                    }
                  }}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-brand/50"
                >
                  <option value="__default__">
                    Ikuti Default Admin {adminDefaultLabel ? `(${adminDefaultLabel})` : ""}
                  </option>
                  {aiModelsList.map((m) => (
                    <option key={m.id || `${m.provider}::${m.model}`} value={`${m.provider}::${m.model}`}>
                      {m.label ? `${m.label} (${m.provider})` : `${m.provider} / ${m.model}`}
                    </option>
                  ))}
                  <option value="__custom__">Custom Provider / Model...</option>
                </select>
              </div>
              {(userAiProvider || userAiModel) && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-muted">Provider</label>
                    <select
                      value={userAiProvider || "gemini"}
                      onChange={(e) => setUserAiProvider(e.target.value)}
                      className="w-full rounded-md border border-border bg-background px-2.5 py-2 text-xs text-foreground outline-none focus:border-brand/50"
                    >
                      <option value="gemini">gemini</option>
                      <option value="openrouter">openrouter</option>
                      <option value="openai">openai</option>
                      <option value="anthropic">anthropic</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-muted">Model ID</label>
                    <input
                      value={userAiModel}
                      onChange={(e) => setUserAiModel(e.target.value)}
                      placeholder="mis. gemini-2.5-flash"
                      className="w-full rounded-md border border-border bg-background px-2.5 py-2 font-mono text-xs text-foreground outline-none focus:border-brand/50"
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={saveApiKeys}
                disabled={savingKeys}
                className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover disabled:opacity-50"
              >
                {savingKeys ? "Menyimpan..." : "Simpan API Keys & Model"}
              </button>
              {keysSavedMsg && <span className="text-xs text-muted">{keysSavedMsg}</span>}
            </div>
          </div>
        )}
      </div>

      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-brand px-5 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200"
        >
          {saved ? <Check className="size-4" /> : null}
          {saved ? t("Saved") : "Save AI Engine"}
        </button>
      </div>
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
