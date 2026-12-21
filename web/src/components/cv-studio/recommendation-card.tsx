"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Check, Loader2, RefreshCw, Target } from "@/components/icons";
import { readFeaturePipelineOverride } from "@/components/prompt-pipeline-picker";

type RecommendationItem = {
  section: string;
  issue: string;
  suggestion: string;
};

export function RecommendationCard({
  n,
  missing,
  dropped,
  recLang,
  onRecLangChange,
  getCurrentCvMarkdown,
  onApplyRecommendation,
}: {
  n: string;
  missing: string[];
  dropped: string[];
  recLang: "id" | "en";
  onRecLangChange: (lang: "id" | "en") => void;
  getCurrentCvMarkdown?: () => string;
  onApplyRecommendation?: (item: RecommendationItem) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [items, setItems] = useState<RecommendationItem[]>([]);
  const [applyingIdx, setApplyingIdx] = useState<number | null>(null);
  const [appliedIdx, setAppliedIdx] = useState<number[]>([]);
  const [appliedHistory, setAppliedHistory] = useState<Array<RecommendationItem & { appliedAt?: string }>>([]);
  const storageKey = `career-ops:applied-recs:${n}`;

  useEffect(() => {
    let cancelled = false;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setAppliedHistory(parsed);
      }
    } catch {}
    fetch(`/api/cv-studio/${encodeURIComponent(n)}/recommendations`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.applied) || data.applied.length === 0) return;
        setAppliedHistory(data.applied);
        try { localStorage.setItem(storageKey, JSON.stringify(data.applied)); } catch {}
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [n, storageKey]);

  const defaultSummary =
    recLang === "en"
      ? missing.length
        ? `Based on the evaluation, consider improving: ${missing.slice(0, 4).join(", ")}.`
        : "Your current tailored CV covers the core evaluation keywords."
      : missing.length
        ? `Dari hasil evaluasi, kamu perlu memperbaiki bagian yang mencakup: ${missing.slice(0, 4).join(", ")}.`
        : "CV tailored saat ini sudah mencakup kata kunci utama dari hasil evaluasi.";

  const analyzeWithAi = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const pipe = readFeaturePipelineOverride("cv_rewrite");
      const res = await fetch(`/api/cv-studio/${encodeURIComponent(n)}/recommendations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language: recLang,
          currentCvMarkdown: getCurrentCvMarkdown?.() || "",
          missingKeywords: missing,
          appliedRecommendations: appliedHistory,
          presetId: pipe.presetId,
          promptId: pipe.promptId,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        summary?: string;
        items?: RecommendationItem[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Gagal menjalankan analisis ulang.");
        return;
      }
      setSummary(data.summary || defaultSummary);
      setItems(Array.isArray(data.items) ? data.items : []);
      setAppliedIdx([]);
    } catch {
      setError("Gagal menghubungi server.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Rekomendasi Evaluasi"
      className="rounded-md border border-brand-border bg-brand-soft px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Target className="size-4 shrink-0 text-brand-text" />
        <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-text">
          {recLang === "en" ? "Evaluation Recommendations" : "Rekomendasi Evaluasi"}
        </h2>
        {appliedHistory.length > 0 && (
          <span className="rounded border border-brand-border bg-surface px-1.5 py-0.5 text-[10px] font-medium text-brand-text tabular-nums">
            {appliedHistory.length} {recLang === "en" ? "applied" : "diterapkan"}
          </span>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select
            aria-label="Bahasa rekomendasi"
            value={recLang}
            onChange={(e) => onRecLangChange(e.target.value === "en" ? "en" : "id")}
            className="h-7 rounded-md border border-border bg-surface px-2 text-xs text-foreground outline-none focus:border-brand"
          >
            <option value="id">Rekomendasi: ID</option>
            <option value="en">Rekomendasi: EN</option>
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => void analyzeWithAi()}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-brand-border bg-surface px-2.5 text-xs font-medium text-brand-text transition-colors hover:bg-surface-hover disabled:opacity-60"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            {recLang === "en" ? "Re-analyze with AI" : "Analisis ulang AI"}
          </button>
        </div>
      </div>

      <p className="mt-2 min-w-0 break-words text-sm text-foreground [overflow-wrap:anywhere]">{summary || defaultSummary}</p>

      {dropped.length > 0 && (
        <p className="mt-1.5 flex items-start gap-1.5 break-words text-xs text-warning [overflow-wrap:anywhere]">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{recLang === "en"
            ? `Dropped keywords to review: ${dropped.join(", ")}`
            : `Kata kunci yang sempat hilang dari versi asli: ${dropped.join(", ")}`}</span>
        </p>
      )}

      {error && <p className="mt-2 text-xs text-destructive">{error}</p>}

      {items.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-brand-border/60 pt-2.5">
          {items.map((item, idx) => {
            const isApplied = appliedIdx.includes(idx);
            const isApplying = applyingIdx === idx;
            return (
              <li key={`${item.section}-${idx}`} className="min-w-0 rounded-md border border-border bg-surface px-3 py-2 text-xs">
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="break-words font-semibold text-foreground [overflow-wrap:anywhere]">{item.section}</div>
                    {item.issue && <div className="mt-0.5 break-words text-muted [overflow-wrap:anywhere]">{item.issue}</div>}
                    <div className="mt-1 break-words text-brand-text [overflow-wrap:anywhere]">{item.suggestion}</div>
                  </div>
                  {onApplyRecommendation && (
                    <button
                      type="button"
                      disabled={isApplying || isApplied}
                      onClick={async () => {
                        setError(null);
                        setApplyingIdx(idx);
                        const result = await onApplyRecommendation(item);
                        setApplyingIdx(null);
                        if (result.ok) {
                          setAppliedIdx((prev) => (prev.includes(idx) ? prev : [...prev, idx]));
                          setAppliedHistory((prev) => {
                            const key = `${item.section}|${item.suggestion}`.toLowerCase();
                            if (prev.some((x) => `${x.section}|${x.suggestion}`.toLowerCase() === key)) return prev;
                            const next = [...prev, { ...item, appliedAt: new Date().toISOString() }].slice(-30);
                            try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
                            return next;
                          });
                        }
                        else setError(result.error || (recLang === "en" ? "Failed to apply recommendation." : "Gagal menerapkan rekomendasi."));
                      }}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-brand-border bg-brand-soft px-2.5 text-[11px] font-medium text-brand-text transition-colors hover:bg-surface-hover disabled:opacity-60"
                    >
                      {isApplying ? <Loader2 className="size-3 animate-spin" /> : isApplied ? <Check className="size-3" /> : <Target className="size-3" />}
                      {isApplied ? (recLang === "en" ? "Applied" : "Diterapkan") : (recLang === "en" ? "Apply" : "Terapkan")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
