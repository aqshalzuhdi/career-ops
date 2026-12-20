"use client";

import { useRef } from "react";
import { ArrowRight, Search } from "@/components/icons";
import { CostBadge } from "@/components/cost/cost-badge";
import { useT } from "@/components/i18n-provider";
import { rich } from "@/lib/i18n/rich";

const EXAMPLES = [
  "AI infra roles at climate startups, remote EU",
  "Forward-deployed engineer at Series A devtools, US-remote",
  "Head of Applied AI at healthtech, posted this week",
] as const;

const STYLE = `
.co-aibox{position:relative;border-radius:0.5rem;border:1px solid var(--border);background:var(--surface);transition:border-color .15s}
.co-aibox:focus-within{border-color:var(--color-brand)}
.co-aibox textarea{width:100%;resize:none;background:transparent;border:none;outline:none;font-size:16px;line-height:1.5;color:inherit}
.co-aibox textarea::placeholder{color:var(--faint)}
@media(prefers-reduced-motion:reduce){.co-aibox{transition:none}}
`;

export function AiSearchBox({
  intent,
  onIntent,
  autoPersonalize,
  onAutoPersonalize,
  onSubmit,
  cliConfigured,
  cliName,
  onRunScan,
}: {
  intent: string;
  onIntent: (s: string) => void;
  autoPersonalize: boolean;
  onAutoPersonalize: (v: boolean) => void;
  onSubmit: () => void;
  cliConfigured: boolean;
  cliName?: string;
  onRunScan: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const t = useT();
  const grow = () => {
    const el = ref.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }
  };

  return (
    <div>
      <style>{STYLE}</style>
      <div className="co-aibox p-4">
        <div className="mb-2 flex items-center gap-2 text-[12px] font-medium text-brand-text">
          <Search className="size-3.5" /> {t("Describe the role - an AI hunts the open web for it")}
        </div>
        <textarea
          ref={ref}
          rows={2}
          value={intent}
          onChange={(e) => {
            onIntent(e.target.value);
            grow();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (intent.trim() || autoPersonalize) onSubmit();
            }
          }}
          placeholder={autoPersonalize ? "Opsional: kosongkan untuk cari otomatis sesuai CV & filter Portals, atau tulis fokus tambahan..." : t("“AI infra at climate startups, remote EU, not staff-level” - plain language, your words")}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={autoPersonalize}
                onChange={(e) => onAutoPersonalize(e.target.checked)}
                className="rounded border-border"
              />
              Personalisasi otomatis dari CV &amp; Filter Portals (Lokasi &amp; Role)
            </label>
            <div className="text-[12px] text-muted">
              {cliConfigured ? (
                rich(t("Reads the public web with {cli} - it costs your tokens."), {
                  cli: <span className="text-foreground">{cliName || t("your CLI")}</span>,
                })
              ) : (
                t("Connect an AI CLI in Config to use AI search.")
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={!intent.trim() && !autoPersonalize}
            onClick={onSubmit}
            className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground transition hover:brightness-110 disabled:opacity-50"
          >
            {t("Search the open web")}
            <CostBadge kind="spend" size="xs" />
            <ArrowRight className="size-4" />
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {EXAMPLES.map((ex) => {
          const label =
            ex === "AI infra roles at climate startups, remote EU"
              ? t("AI infra roles at climate startups, remote EU")
              : ex === "Forward-deployed engineer at Series A devtools, US-remote"
                ? t("Forward-deployed engineer at Series A devtools, US-remote")
                : t("Head of Applied AI at healthtech, posted this week");
          return (
            <button
              key={ex}
              type="button"
              onClick={() => onIntent(label)}
              className="rounded-md border border-border bg-surface px-3 py-1.5 text-[12px] text-muted transition hover:border-brand/40 hover:text-brand-text"
            >
              {label}
            </button>
          );
        })}
        <button type="button" onClick={onRunScan} className="ml-auto inline-flex items-center gap-1 text-[12px] text-faint transition hover:text-foreground">
          {t("or run the free Scan instead →")}
        </button>
      </div>
    </div>
  );
}
