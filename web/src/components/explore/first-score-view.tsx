"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, X, FileText, Compass, ShieldCheck, Coins } from "lucide-react";
import { cn } from "@/lib/cn";
import { instrumentSerif } from "@/lib/fonts";
import { parseReport, scoreTone, legitimacyTone } from "@/lib/format";
import { useJobs, type Job } from "@/components/jobs/job-store";
import { useT } from "@/components/i18n-provider";
import type { T } from "@/lib/i18n";

const SEEN_KEY = "career-ops:first-score-seen";

const STYLE = `
.co-aha{position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;padding:1.2rem;background:rgba(0,0,0,.5)}
.co-aha__card{position:relative;width:min(34rem,100%);border-radius:0.5rem;border:1px solid var(--border);background:var(--surface);overflow:hidden}
.co-aha__glow{display:none}
.co-aha__grade{font-variant-numeric:tabular-nums;line-height:1}
`;

function extractWhy(t: T, job: Job): string {
  const s = (job.result?.summary || "").trim();
  if (s.length > 30) return s.replace(/\.$/, "") + ".";
  const body = parseReport(job.text || "").body;
  const para = body
    .split(/\n{2,}/)
    .map((p) => p.replace(/[#*>`-]/g, "").replace(/\s+/g, " ").trim())
    .find((p) => p.length > 60 && /\b(you|your|fit|match|strong|experience|background)\b/i.test(p));
  return para ? para.slice(0, 240) : t("You're a strong match for this role - open the full report for the breakdown.");
}

export function FirstScoreView() {
  const router = useRouter();
  const { jobs } = useJobs();
  const t = useT();
  const [dismissed, setDismissed] = useState(false);
  const [seen, setSeen] = useState(true);

  useEffect(() => {
    try {
      setSeen(localStorage.getItem(SEEN_KEY) === "1");
    } catch {
      setSeen(false);
    }
  }, []);

  const firstDone = useMemo(
    () => jobs.filter((j) => j.kind === "evaluate" && j.status === "done").sort((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0))[0],
    [jobs],
  );

  const panelRef = useRef<HTMLDivElement>(null);
  const open = !seen && !dismissed && !!firstDone;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => panelRef.current?.querySelector<HTMLElement>("a, button")?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        try {
          localStorage.setItem(SEEN_KEY, "1");
        } catch {
          
        }
        setDismissed(true);
        return;
      }
      if (e.key === "Tab" && panelRef.current) {
        const f = panelRef.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.clearTimeout(timer);
      prev?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const why = extractWhy(t, firstDone);
  const score = firstDone.result?.score ?? null;
  const meta = parseReport(firstDone.text || "");
  const legit = meta.legitimacy;
  const company = firstDone.title.replace(/^[^·]*·\s*/, "");
  const role = firstDone.subtitle || "";
  const tone = score != null ? scoreTone(`${score}`) : "muted";

  const close = () => {
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {
      
    }
    setDismissed(true);
  };

  return (
    <div className="co-aha" role="dialog" aria-modal="true" aria-label={t("Your first score")} onClick={close}>
      <style>{STYLE}</style>
      <div ref={panelRef} className="co-aha__card" onClick={(e) => e.stopPropagation()}>
        <div className="co-aha__glow" />
        <button onClick={close} aria-label={t("Close")} className="absolute right-3 top-3 z-10 rounded-md p-1.5 text-faint transition hover:text-foreground">
          <X className="size-4" />
        </button>

        <div className="relative px-7 pb-7 pt-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-brand-text">
            {t("the job we found you - scored")}
          </p>

          <div className="mt-4 flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <h2 className={`${instrumentSerif.className} truncate text-2xl leading-tight text-foreground`}>{role || company}</h2>
              {role && <p className="truncate text-sm text-muted">{company}</p>}
            </div>
            {score != null && (
              <div className="shrink-0 text-right">
                <div
                  className={cn(
                    "co-aha__grade text-5xl font-semibold",
                    tone === "good" ? "text-emerald-500" : tone === "warn" ? "text-amber-500" : tone === "bad" ? "text-red-400" : "text-muted",
                  )}
                >
                  {score}
                </div>
                <div className="text-[11px] uppercase tracking-wide text-faint">{t("/ 5 fit")}</div>
              </div>
            )}
          </div>

          
          <blockquote className={`${instrumentSerif.className} mt-5 border-l-2 border-brand/40 pl-4 text-[19px] leading-snug text-foreground`}>
            <CheckCircle2 className="mb-1 inline size-4 text-brand-text" /> {why}
          </blockquote>

          {legit && (
            <div
              className={cn(
                "mt-4 inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium",
                legitimacyTone(legit) === "good" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-400" : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-400",
              )}
            >
              <ShieldCheck className="size-3" /> {t("Legitimacy: {value}", { value: legit })}
            </div>
          )}

          <p className="mt-5 flex items-center gap-1.5 text-[12px] text-faint">
            <Coins className="size-3.5" /> {t("That ran on your own AI. Everything before it - finding this job - was free.")}
          </p>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              onClick={() => {
                close();
                router.push("/pipeline?tab=EVALUATED");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-brand-foreground transition hover:brightness-110"
            >
              <FileText className="size-4" /> {t("See the full report")}
            </button>
            <button
              onClick={() => {
                close();
                router.push("/explore");
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface/50 px-4 py-2.5 text-sm font-medium text-foreground transition hover:border-brand/40 hover:text-brand-text"
            >
              <Compass className="size-4" /> {t("Find more like this")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
