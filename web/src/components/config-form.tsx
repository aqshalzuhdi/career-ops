"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Terminal,
  KeyRound,
  Loader2,
  CircleDashed,
  ExternalLink,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Modal } from "@/components/ui/modal";
import { CadenceSettings } from "@/components/followups/cadence-settings";
import { PageFormatSettings } from "@/components/page-format-settings";
import { TemplatesSection } from "@/components/templates/templates-section";
import { persistCliId, readSavedCliId } from "@/lib/saved-cli";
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

type Mode = "cli" | "key" | "manual";

const PROVIDERS = [
  { id: "anthropic", label: "Anthropic (Claude)" },
  { id: "openai", label: "OpenAI" },
  { id: "google", label: "Google (Gemini)" },
  { id: "openrouter", label: "OpenRouter" },
] as const;

export function ConfigForm() {
  const t = useT();
  const [mode, setMode] = useState<Mode>("cli");
  const [clis, setClis] = useState<Cli[] | null>(null);
  const [cliId, setCliId] = useState<string>("");
  const [provider, setProvider] = useState("anthropic");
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
    usage?: { totalTokens: number; totalUsd: number; totalIdr: number; requests: number };
    openRouterCredits?: { remainingUsd: number; remainingIdr: number } | null;
  } | null>(null);
  const [logos, setLogos] = useState(true);
  const [saved, setSaved] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [includeEnv, setIncludeEnv] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetErr, setResetErr] = useState<string | null>(null);

  async function handleResetAll() {
    setResetting(true);
    setResetErr(null);
    try {
      const r = await fetch("/api/workspace/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ includeEnv }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        setResetErr(data.error || "Gagal mereset workspace");
        setResetting(false);
        return;
      }
      window.location.href = "/";
    } catch {
      setResetErr("Gagal menghubungi server");
      setResetting(false);
    }
  }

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
      .then((d) => { if (d) setAiUsageInfo(d); })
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
        if (v.provider) setProvider(v.provider);
        if (typeof v.logos === "boolean") setLogos(v.logos);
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

  useEffect(() => {
    if (clis && clis.filter((c) => c.installed).length === 0 && directAiLabel && !readSavedCliId()) {
      setMode("key");
      setCliId("direct-api");
      persistCliId("direct-api");
    }
  }, [clis, directAiLabel]);

  useEffect(() => {
    if (clis && cliId && !readSavedCliId()) persistCliId(cliId);
  }, [clis, cliId]);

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
        setKeysSavedMsg("API Keys tersimpan.");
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
    writeConfig(localStorage, window, { mode, cliId: nextCliId, provider, logos });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  const installed = clis?.filter((c) => c.installed) ?? [];

  return (
    <div className="mx-auto max-w-2xl px-6 py-10">
      <h1 className="font-display text-2xl tracking-tight text-landing">{t("Config")}</h1>
      <p className="mt-1 text-sm text-muted">
        {t("Run career-ops on your own AI, right on your computer. Your CV and data never leave your machine.")}
      </p>

      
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
            <p className="mb-1 text-sm text-muted">
              {t("career-ops uses an AI tool you already have - signed in, your own usage, nothing to paste.")}
            </p>
            <p className="mb-3 text-xs text-faint">{t("Works with Claude Code, Codex, OpenCode and more - free ones work great.")}</p>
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
                  const rowClassName = cn(
                    "flex items-center gap-3 rounded-md border px-4 py-3 text-sm transition-colors",
                    selected
                      ? "border-brand/50 bg-brand-soft"
                      : c.installed
                        ? "border-border bg-surface"
                        : "border-border/60 bg-surface",
                  );

                  if (c.installed) {
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCliId(c.id)}
                        aria-pressed={selected}
                        className={cn(rowClassName, "w-full cursor-pointer text-left")}
                      >
                        <Check className="size-4 shrink-0 text-success" />
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          <span className={cn("font-medium", selected ? "text-foreground" : "")}>
                            {c.name}
                          </span>
                          <span className="font-mono text-xs text-faint">{c.run}</span>
                        </span>
                        <span className="hidden max-w-[40%] shrink-0 truncate text-xs text-faint sm:block">
                          {c.path}
                        </span>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={c.id}
                      className={rowClassName}
                    >
                      <CircleDashed className="size-4 shrink-0 text-faint" />
                      <button
                        type="button"
                        disabled
                        className="flex flex-1 items-center gap-2 text-left max-sm:min-h-[44px] cursor-default"
                      >
                        <span className="font-medium text-muted">
                          {c.name}
                        </span>
                        <span className="font-mono text-xs text-faint">{c.run}</span>
                      </button>
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center justify-center gap-1 text-xs text-brand-text hover:underline max-sm:min-h-[44px]"
                      >
                        {t("Install")} <ExternalLink className="size-3" />
                      </a>
                    </div>
                  );
                })}
                {installed.length === 0 && (
                  <p className="rounded-md border border-dashed border-border bg-surface p-4 text-xs text-muted">
                    {t("No supported CLI found on your PATH. Install one (e.g. Claude Code, Gemini CLI, OpenCode) to get started.")}
                  </p>
                )}
                <p className="mt-2 text-[11px] leading-relaxed text-faint">
                  {rich(t("Best on <b>Claude Code</b> (live progress, the agentic apply + AI search, reliable evaluation persistence). Other CLIs work for the core flows with reduced features."), {
                    b: (c) => <span className="text-muted">{c}</span>,
                  })}
                </p>
              </div>
            )}
          </div>
        )}

        {mode === "key" && (
          <div className="space-y-4 rounded-md border border-border bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-medium text-foreground">Direct AI API (ENV / Per-User)</div>
                <div className="text-xs text-faint">
                  {directAiLabel
                    ? `Provider aktif terdeteksi: ${directAiLabel}. Klik Save config untuk menggunakannya.`
                    : "Isi minimal satu API key di bawah ini atau pasang di file .env server."}
                </div>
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
            <div className="grid gap-3 sm:grid-cols-2 border-t border-border pt-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted">
                  Model AI Pilihan User
                </label>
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
            {aiUsageInfo?.usage && (aiUsageInfo.usage.requests > 0 || aiUsageInfo.openRouterCredits) && (
              <div className="rounded-md border border-border bg-background px-3 py-2 text-xs text-muted">
                {aiUsageInfo.usage.requests > 0 && (
                  <p>
                    Total pemakaian akun:{" "}
                    <span className="font-mono text-foreground">
                      {aiUsageInfo.usage.totalTokens.toLocaleString("id-ID")} token
                    </span>{" "}
                    ({aiUsageInfo.usage.requests} request · ~Rp{" "}
                    {Math.round(aiUsageInfo.usage.totalIdr).toLocaleString("id-ID")} / $
                    {aiUsageInfo.usage.totalUsd.toFixed(4)})
                  </p>
                )}
                {aiUsageInfo.openRouterCredits && (
                  <p className="mt-1">
                    Sisa kredit OpenRouter:{" "}
                    <span className="font-mono text-brand-text">
                      ${aiUsageInfo.openRouterCredits.remainingUsd.toFixed(4)} (~Rp{" "}
                      {Math.round(aiUsageInfo.openRouterCredits.remainingIdr).toLocaleString("id-ID")})
                    </span>
                  </p>
                )}
              </div>
            )}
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

        {mode === "manual" && (
          <div className="rounded-md border border-dashed border-border bg-surface p-4 text-sm text-muted">
            {t("The easiest way in - no keys, nothing to set up. On the roadmap.")}
          </div>
        )}
      </div>

      
      <label className="mt-8 mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-muted">
        {t("Appearance")}
      </label>
      <button
        type="button"
        onClick={() => setLogos((v) => !v)}
        className="flex w-full items-center justify-between gap-4 rounded-md border border-border bg-surface px-4 py-3 text-left transition-colors hover:bg-surface-hover"
      >
        <span className="min-w-0">
          <span className="block text-sm font-medium text-foreground">{t("Company logos")}</span>
          <span className="mt-0.5 block text-xs text-faint">
            {t("Show each company's real logo. Fetched once through your local server and cached on disk - only the employer domain is sent to a third party. Off = colored monograms only.")}
          </span>
        </span>
        <span
          className={cn(
            "relative h-6 w-11 shrink-0 rounded-md transition-colors",
            logos ? "bg-brand" : "bg-surface-hover",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 size-5 rounded-md bg-white shadow transition-transform",
              logos ? "translate-x-[1.375rem]" : "translate-x-0.5",
            )}
          />
        </span>
      </button>

      <CadenceSettings />

      <PageFormatSettings />

      <TemplatesSection kind="cv" />

      <TemplatesSection kind="cover" />

      <div className="mt-8 flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-brand px-5 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 max-sm:min-h-[44px]"
        >
          {saved ? <Check className="size-4" /> : null}
          {saved ? t("Saved") : t("Save config")}
        </button>
        <span className="text-xs text-faint">{t("Local-first · on our roadmap")}</span>
      </div>

      <section className="mt-10 rounded-md border border-destructive-border bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-destructive">Reset All Setup</h2>
            <p className="mt-1 text-xs text-muted">
              Kosongkan seluruh pengaturan akun ini (portals.yml, CV, profile.yml, pipeline, dan laporan) untuk memulai ulang dari nol.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setResetErr(null);
              setIncludeEnv(false);
              setResetOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-destructive-border bg-destructive-soft px-3.5 py-2 text-xs font-medium text-destructive transition-colors hover:bg-destructive hover:text-white"
          >
            <Trash2 className="size-3.5" />
            Reset All Setup
          </button>
        </div>
      </section>

      <Modal
        isOpen={resetOpen}
        onClose={() => !resetting && setResetOpen(false)}
        labelledBy="reset-setup-title"
        panelClassName="w-full max-w-md rounded-md border border-border bg-surface p-5 shadow-lg"
      >
        <h3 id="reset-setup-title" className="text-base font-semibold text-destructive">
          Reset All Setup?
        </h3>
        <p className="mt-1.5 text-xs text-muted">
          Tindakan ini akan menghapus <code>portals.yml</code>, <code>cv.md</code>, <code>config/profile.yml</code>, data pipeline, dan seluruh laporan di workspace akunmu, lalu mengembalikannya ke kondisi kosong awal.
        </p>
        <label className="mt-4 flex items-center gap-2 text-xs text-foreground">
          <input
            type="checkbox"
            checked={includeEnv}
            onChange={(e) => setIncludeEnv(e.target.checked)}
            className="rounded border-border"
          />
          Hapus juga API Keys (.env)
        </label>
        {resetErr && <p className="mt-2 text-xs text-destructive">{resetErr}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={resetting}
            onClick={() => setResetOpen(false)}
            className="rounded-md border border-border px-3 py-1.5 text-xs text-muted hover:text-foreground disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={resetting}
            onClick={handleResetAll}
            className="inline-flex items-center gap-1.5 rounded-md bg-destructive px-4 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {resetting && <Loader2 className="size-3.5 animate-spin" />}
            Ya, Reset Sekarang
          </button>
        </div>
      </Modal>
    </div>
  );
}

function ModeCard({
  active,
  onClick,
  icon: Icon,
  title,
  hint,
  disabled,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className={cn(
        "flex flex-col gap-1.5 rounded-md border px-4 py-3 text-left transition-colors",
        disabled
          ? "cursor-not-allowed border-border bg-surface opacity-55"
          : active
            ? "border-brand/50 bg-brand-soft"
            : "border-border bg-surface hover:bg-surface-hover",
      )}
    >
      <Icon className={cn("size-4", active && !disabled ? "text-brand-text" : "text-muted")} />
      <span className="text-sm font-medium text-foreground">{title}</span>
      <span className="text-xs text-faint">{hint}</span>
    </button>
  );
}
