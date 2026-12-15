"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

type State = { default: number; min: number; max: number; override: number | null };

const PRESETS: { value: number | null; label: string; hint: string }[] = [
  { value: null, label: "Default", hint: "Follows global admin default" },
  { value: 1, label: "1 page", hint: "Strict single-page resume" },
  { value: 3, label: "3 pages", hint: "Extended experience or academic CV" },
  { value: 4, label: "4 pages", hint: "Comprehensive portfolio CV" },
];

export function CvPageBudgetSettings() {
  const [state, setState] = useState<State | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [customValue, setCustomValue] = useState<string>("");
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoadError(false);
    fetch("/api/cv-page-budget")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((d: State) => {
        setState(d);
        setChoice(d.override);
        setCustomValue(d.override !== null ? String(d.override) : "");
      })
      .catch(() => setLoadError(true));
  }, []);
  useEffect(load, [load]);

  const save = async () => {
    if (!state) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/cv-page-budget", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ max_pages: choice }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof j.error === "string" ? j.error : "Could not save.");
      } else {
        setState({ ...state, override: choice });
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      }
    } catch {
      setError("Could not save.");
    }
    setSaving(false);
  };

  const unchanged = state !== null && choice === state.override;

  return (
    <div>
      <span id="cv-max-pages-label" className="mt-8 mb-2 block text-xs font-semibold uppercase tracking-[0.18em] text-muted">
        Max CV pages
      </span>
      <div className="rounded-md border border-border bg-surface p-4">
        <p className="text-xs leading-relaxed text-faint">
          Maximum page limit for generated CV PDFs. Saved to{" "}
          <span className="font-mono text-muted">cv.max_pages</span> in{" "}
          <span className="font-mono text-muted">config/profile.yml</span>. Passing{" "}
          <span className="font-mono text-muted">maxPages</span> in the API request or{" "}
          <span className="font-mono text-muted">--max-pages</span> in CLI overrides this value for a single render.
        </p>
        {loadError ? (
          <div className="mt-3 text-sm text-muted">
            <p className="text-destructive">
              Couldn&apos;t read your current CV page limit from{" "}
              <span className="font-mono">config/profile.yml</span>.
            </p>
            <button
              type="button"
              onClick={load}
              className="mt-2 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium transition-colors hover:bg-surface-hover"
            >
              Retry
            </button>
          </div>
        ) : state === null ? (
          <div className="mt-3 flex items-center gap-2 text-sm text-muted">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </div>
        ) : (
          <>
            <div role="group" aria-labelledby="cv-max-pages-label" className="mt-3 grid gap-2 sm:grid-cols-2">
              {PRESETS.map((o) => (
                <button
                  key={o.value ?? "default"}
                  type="button"
                  onClick={() => {
                    setChoice(o.value);
                    setCustomValue(o.value !== null ? String(o.value) : "");
                    setError(null);
                  }}
                  aria-pressed={choice === o.value}
                  className={cn(
                    "rounded-md border px-4 py-2.5 text-left transition-colors max-sm:min-h-[44px]",
                    choice === o.value
                      ? "border-brand/50 bg-brand-soft text-foreground"
                      : "border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground",
                  )}
                >
                  <span className="block text-sm font-medium">{o.value === null ? `Default (${state.default} ${state.default === 1 ? "page" : "pages"})` : o.label}</span>
                  <span className="mt-0.5 block text-xs text-faint">{o.hint}</span>
                </button>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <label htmlFor="cv-max-pages-custom" className="text-xs text-muted">
                Custom ({state.min}-{state.max}):
              </label>
              <input
                id="cv-max-pages-custom"
                type="number"
                min={state.min}
                max={state.max}
                placeholder={String(state.default)}
                value={customValue}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomValue(val);
                  setError(null);
                  if (val.trim() === "") {
                    setChoice(null);
                    return;
                  }
                  const n = Number(val);
                  if (Number.isInteger(n) && n >= state.min && n <= state.max) {
                    setChoice(n);
                  } else {
                    setError(`Enter a whole number between ${state.min} and ${state.max}.`);
                  }
                }}
                className="w-24 rounded-md border border-border bg-surface px-2.5 py-1 text-xs text-foreground focus:border-brand/50 focus:outline-none"
              />
            </div>
            {error && <p role="alert" className="mt-3 text-xs text-destructive">{error}</p>}
            <button
              type="button"
              onClick={save}
              disabled={saving || unchanged || Boolean(error)}
              className={cn(
                "mt-4 inline-flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium transition-colors hover:bg-surface-hover",
                "disabled:pointer-events-none disabled:opacity-60",
              )}
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : saved ? <Check className="size-3.5 text-success" /> : null}
              {saved ? "Saved" : "Save max pages"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
