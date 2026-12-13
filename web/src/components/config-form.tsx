"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Loader2, Trash2, ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Modal } from "@/components/ui/modal";
import { CadenceSettings } from "@/components/followups/cadence-settings";
import { CONFIG_KEY as STORAGE_KEY, writeConfig } from "@/lib/config-events.mjs";
import { useT } from "@/components/i18n-provider";

export function ConfigForm() {
  const t = useT();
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

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const v = JSON.parse(raw);
        if (typeof v.logos === "boolean") setLogos(v.logos);
      }
    } catch {}
  }, []);

  function save() {
    let existing: Record<string, unknown> = {};
    try {
      existing = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch {}
    writeConfig(localStorage, window, {
      ...existing,
      mode: existing.mode === "key" ? "key" : "cli",
      cliId: typeof existing.cliId === "string" ? existing.cliId : "",
      provider: typeof existing.provider === "string" ? existing.provider : "anthropic",
      logos,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <div className="mx-auto max-w-2xl px-6 py-10">
      <h1 className="font-display text-2xl tracking-tight text-landing">{t("Config")}</h1>
      <p className="mt-1 text-sm text-muted">
        Pengaturan tampilan web, ritme follow-up, dan reset workspace.
      </p>

      <div className="mt-6 grid gap-2 sm:grid-cols-3">
        <Link
          href="/ai-settings"
          className="flex items-center justify-between rounded-md border border-border bg-surface px-3.5 py-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
        >
          <span>AI &amp; Usage</span>
          <ArrowRight className="size-3.5 text-muted" />
        </Link>
        <Link
          href="/personalization"
          className="flex items-center justify-between rounded-md border border-border bg-surface px-3.5 py-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
        >
          <span>Personalization</span>
          <ArrowRight className="size-3.5 text-muted" />
        </Link>
        <Link
          href="/templates"
          className="flex items-center justify-between rounded-md border border-border bg-surface px-3.5 py-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
        >
          <span>Templates &amp; PDF</span>
          <ArrowRight className="size-3.5 text-muted" />
        </Link>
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
