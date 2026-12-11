"use client";

import { Loader2, Wand2, Asterisk, Paperclip, Target, ArrowUpRight, ShieldCheck, RotateCcw, FileCheck2, AlertTriangle, Terminal, Check, ScanLine, PenLine, CheckCircle2, Info, ExternalLink, MousePointerClick, ArrowLeft, ClipboardCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ApplyIssue, DriveStep } from "@/lib/apply/issue";
import { useApply } from "@/components/apply/apply-provider";
import { needsLeaveConfirmation, resolveReturnPath } from "@/lib/apply/exit.mjs";
import { markAppliedEnabled } from "@/lib/apply/mark-applied.mjs";
import { showPrefilledBanner } from "@/lib/apply/prefilled-banner.mjs";
import { reopenApplyOptions } from "@/lib/apply/reopen-options.mjs";
import { checklistHrefFor } from "@/lib/apply/checklist-href.mjs";
import { resumeFieldNotice } from "@/lib/apply/handoff-gate.mjs";
import type { ApplyField } from "@/lib/apply/extract";
import { cn } from "@/lib/cn";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { useT } from "@/components/i18n-provider";
import type { T } from "@/lib/i18n";

const STYLE = `
@keyframes co-rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
.co-rise{animation:co-rise .55s cubic-bezier(.22,1,.36,1) both}
@keyframes co-flash{0%{box-shadow:0 0 0 0 hsl(26 82% 55% / 0)}22%{box-shadow:0 0 0 3px hsl(26 82% 55% / .38)}100%{box-shadow:0 0 0 0 hsl(26 82% 55% / 0)}}
.co-flash{animation:co-flash 1.15s ease both;border-radius:.6rem}
@keyframes co-shim{0%{background-position:-200% 0}100%{background-position:200% 0}}
.co-skel{background:linear-gradient(90deg, color-mix(in srgb,var(--fg) 5%, transparent) 25%, color-mix(in srgb,var(--fg) 12%, transparent) 37%, color-mix(in srgb,var(--fg) 5%, transparent) 63%);background-size:200% 100%;animation:co-shim 1.6s linear infinite;border-radius:.5rem}
@keyframes co-orb{0%,100%{transform:scale(1);opacity:.55}50%{transform:scale(1.35);opacity:.9}}
.co-orb{animation:co-orb 2.4s ease-in-out infinite}
@keyframes co-spin{to{transform:rotate(360deg)}}
.co-ring{animation:co-spin 3s linear infinite}
@media (prefers-reduced-motion: reduce){.co-rise,.co-flash,.co-skel,.co-orb,.co-ring{animation:none}}
`;

export function ApplyView() {
  const a = useApply();
  const t = useT();
  const [input, setInput] = useState("");

  if (a.status === "idle" || a.status === "error") {
    return (
      <div>
        <div className="flex max-w-2xl items-center gap-2 rounded-md border border-border bg-surface/70 py-1.5 pl-4 pr-1.5 transition focus-within:border-brand/50 focus-within:">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && a.open(input.trim(), reopenApplyOptions(input.trim(), a))}
            placeholder={t("Paste an application form URL (Ashby, Lever, Greenhouse…)")}
            className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none placeholder:text-faint"
          />
          <button
            onClick={() => a.open(input.trim(), reopenApplyOptions(input.trim(), a))}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-brand px-4 py-1.5 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200"
          >
            <Wand2 className="size-4" /> {t("Read form")}
          </button>
        </div>
        {a.blockedAts ? (
          <div className="mt-4 max-w-2xl rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3.5">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
              <div className="min-w-0">
                <p className="text-sm text-amber-800 dark:text-amber-300">{a.blockedAts.message}</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                  {a.blockedAts.postingUrl ? (
                    <a href={a.blockedAts.postingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand-text hover:underline">
                      {t("Open the posting")} <ExternalLink className="size-3" />
                    </a>
                  ) : null}
                  {a.blockedAts.checklistHref ? (
                    <Link href={a.blockedAts.checklistHref} className="inline-flex items-center gap-1 text-xs font-medium text-brand-text hover:underline">
                      {t("CV path and answers")}
                    </Link>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        ) : a.error ? (
          <div className="mt-4 max-w-2xl rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3.5">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
              <div className="min-w-0">
                <p className="text-sm text-amber-800 dark:text-amber-300">{a.error}</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                  {a.url && /^https?:\/\//.test(a.url) && (
                    <a href={a.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand-text hover:underline">
                      {t("Open the form directly")} <ExternalLink className="size-3" />
                    </a>
                  )}
                  {checklistHrefFor(a.n) && (
                    <Link href={checklistHrefFor(a.n) ?? ""} className="inline-flex items-center gap-1 text-xs font-medium text-brand-text hover:underline">
                      {t("CV path and answers")}
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : null}
        
        {a.status === "error" && <ApplyExitBar />}
      </div>
    );
  }

  const opening = a.status === "opening";
  const driving = a.status === "driving";
  const prefilling = a.status === "prefilling";
  const filling = a.status === "filling";
  const done = a.status === "done";
  const prefilled = showPrefilledBanner(a.status, a.issues);
  const busy = opening || driving;
  const phase = busy ? 0 : prefilling ? 1 : 2;

  return (
    <div className="mx-auto max-w-2xl">
      <style>{STYLE}</style>

      
      <PhaseRail phase={phase} />

      {!busy && (
        <div className="co-rise mb-4 flex items-baseline justify-between gap-3">
          <h2 className="font-display text-xl text-landing drop-">{a.title || t("Application")}</h2>
          <button onClick={a.reset} className="inline-flex items-center gap-1 text-xs text-faint transition-colors hover:text-foreground">
            <RotateCcw className="size-3" /> {t("new")}
          </button>
        </div>
      )}

      
      {opening && (
        <>
          <ProcessingHero title={t("Reading your form…")} subtitle={t("Opening the real application on your machine and reading every field.")} />
          <FieldSkeleton />
        </>
      )}

      
      {driving && <DrivePanel steps={a.driveSteps} />}

      {a.error && (
        <p className="co-rise mb-3 flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {a.error}
        </p>
      )}

      {!busy && (
        <div className="co-rise">
          <ApplyIssues issues={a.issues} />
          
          {prefilling && (
            <div className="mb-4 flex items-center gap-3 rounded-lg border border-brand/30 bg-brand-soft/60 px-4 py-3">
              <span className="relative grid size-8 shrink-0 place-items-center">
                <span className="co-orb absolute inset-0 rounded-full bg-brand/40 blur-[6px]" />
                <Target className="size-4 text-brand-text" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-medium text-foreground">{t("Drafting your answers…")}</div>
                <RotatingStatus />
              </div>
              <Loader2 className="ml-auto size-4 shrink-0 animate-spin text-brand-text" />
            </div>
          )}

          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button
              onClick={a.prefill}
              disabled={prefilling || filling}
              className="inline-flex items-center gap-1.5 rounded-md border border-brand/40 bg-brand-soft px-3.5 py-1.5 text-sm font-medium text-brand-text transition-colors hover:bg-brand/15 disabled:opacity-50"
            >
              {prefilling ? <Loader2 className="size-4 animate-spin" /> : <Target className="size-4" />}
              {prefilling ? t("Drafting from your CV…") : t("Pre-fill from my CV")}
            </button>
            <span className="text-xs text-muted">{t("…or ask the corner assistant to write/revise any answer.")}</span>
          </div>

          {(prefilling || a.prefillLog.length > 0) && (
            <details className="mb-4 rounded-lg border border-border bg-surface/60" open={false}>
              <summary className="flex cursor-pointer select-none items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-muted">
                <Terminal className="size-3.5" /> {t("Pre-fill diagnostics")}
                {prefilling && <Loader2 className="size-3 animate-spin text-brand-text" />}
                <span className="ml-auto text-faint">{t("{n} steps", { n: a.prefillLog.length })}</span>
              </summary>
              <div className="max-h-52 overflow-y-auto border-t border-border px-3 py-2">
                <ol className="space-y-0.5 font-mono text-[11px] leading-relaxed text-muted">
                  {a.prefillLog.map((l, i) => (
                    <li key={i} className={l.startsWith("✗") ? "text-amber-800 dark:text-amber-400" : ""}>
                      {l}
                    </li>
                  ))}
                  {prefilling && <li className="text-faint">…</li>}
                </ol>
              </div>
            </details>
          )}

          
          <div className="space-y-1 rounded-lg border border-border/70 bg-surface/80 p-2 sm:p-3">
            {a.fields.map((f, i) => (
              <div key={f.id} className="co-rise rounded-lg px-3 py-2.5" style={{ animationDelay: `${Math.min(i * 45, 700)}ms` }}>
                <FieldRow
                  field={f}
                  value={a.answers[f.id] ?? ""}
                  needs={!!a.meta[f.id]?.needsConfirmation}
                  reason={a.meta[f.id]?.reason}
                  index={i}
                  drafting={prefilling}
                  cvAttached={a.cvAttached}
                  onChange={(v) => a.setAnswer(f.id, v)}
                />
              </div>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              onClick={a.fill}
              disabled={filling || prefilling}
              className="inline-flex items-center gap-2 rounded-md bg-brand px-5 py-2.5 text-sm font-medium text-brand-foreground transition-all hover:bg-brand-200 hover: disabled:opacity-50"
            >
              {filling ? <Loader2 className="size-4 animate-spin" /> : <ArrowUpRight className="size-4" />}
              {filling ? t("Filling the real form…") : t("Fill the real form & review")}
            </button>
            <button
              onClick={a.agentFill}
              disabled={filling || prefilling}
              title={t("Let the AI drive the real form and fill it field-by-field (for tricky / multi-step forms). It never submits.")}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-4 py-2.5 text-sm font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand-text disabled:opacity-50"
            >
              <MousePointerClick className="size-4" /> {t("Let the AI fill it")}
            </button>
            <p className="inline-flex items-center gap-1.5 text-xs text-muted">
              <ShieldCheck className="size-3.5 text-emerald-500" /> {t("Never submits - you click Submit yourself.")}
            </p>
          </div>

          
          {filling && a.driveSteps.length > 0 && <div className="mt-6"><DrivePanel steps={a.driveSteps} filling /></div>}

          {(filling || done) && a.steps.length > 0 && (
            <div className="co-rise mt-6">
              <div className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-faint">{t("Behind the scenes")}</div>
              <div className="flex gap-2 overflow-x-auto pb-2">
                {a.steps.map((s, i) => (
                  <figure key={i} className="shrink-0">
                    {s.thumb ? (

                      <img src={s.thumb} alt="" className="h-24 w-36 rounded-md border border-border object-cover" />
                    ) : (
                      <div className="flex h-24 w-36 items-center justify-center rounded-md border border-dashed border-border text-faint">…</div>
                    )}
                    <figcaption className={cn("mt-1 w-36 truncate text-[10px]", s.ok ? "text-faint" : "text-amber-500")}>{s.label || t("field")}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}
          {prefilled && (
            <div className="co-rise mt-4 flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-500" />
              <div>
                <span className="font-medium text-emerald-800 dark:text-emerald-400">{t("The real form is now in front, pre-filled.")}</span>{" "}
                <span className="text-muted">{t("Review it and click Submit yourself - career-ops never submits for you.")}</span>
              </div>
            </div>
          )}
        </div>
      )}

      
      <ApplyExitBar />
    </div>
  );
}

function ApplyExitBar() {
  const a = useApply();
  const router = useRouter();
  const t = useT();
  const [confirming, setConfirming] = useState(false);
  const [marking, setMarking] = useState(false);
  const [error, setError] = useState("");

  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);

  function leave() {
    if (!onPage.current) return;
    const target = resolveReturnPath(a.from);
    a.reset();
    router.push(target);
    router.refresh();
  }

  async function markApplied() {
    if (!markAppliedEnabled({ status: a.status, issues: a.issues }).enabled) return;
    setMarking(true);
    setError("");
    try {
      const res = await fetch("/api/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ n: a.n, status: "Applied" }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        if (!onPage.current) return;
        setError(d.error || t("Couldn't mark it applied - the tracker row is unchanged."));
        setMarking(false);
        return;
      }
      leave();
    } catch {
      if (!onPage.current) return;

      setError(t("Couldn't confirm the update - check the row in your tracker before relying on it."));
      setMarking(false);
    }
  }

  if (confirming) {
    return (
      <div className="co-rise mt-8 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
        <p className="text-sm font-medium text-foreground">{t("Leave this application?")}</p>
        <p className="mt-1 text-xs text-muted">{t("Your drafted answers live only on this page. Going back discards them and closes the form.")}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            onClick={leave}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-amber-600 max-sm:min-h-[44px]"
          >
            <ArrowLeft className="size-3.5" /> {t("Leave and discard")}
          </button>
          <button
            onClick={() => setConfirming(false)}
            className="rounded-md border border-border px-3 py-1.5 text-xs text-muted transition-colors hover:text-foreground max-sm:min-h-[44px]"
          >
            {t("Stay here")}
          </button>
        </div>
      </div>
    );
  }

  const appliedGate = markAppliedEnabled({ status: a.status, issues: a.issues });
  return (
    <div className="mt-8 border-t border-border/70 pt-5">
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => (needsLeaveConfirmation({ status: a.status, answers: a.answers }) ? setConfirming(true) : leave())}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-4 py-2 text-sm font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand-text max-sm:min-h-[44px]"
        >
          <ArrowLeft className="size-4" /> {t("Back")}
        </button>
        {a.n && (
          <button
            onClick={markApplied}
            disabled={!appliedGate.enabled || marking}
            title={appliedGate.hint}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-medium text-emerald-800 transition-colors hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-400 max-sm:min-h-[44px]"
          >
            {marking ? <Loader2 className="size-4 animate-spin" /> : <ClipboardCheck className="size-4" />}
            {marking ? t("Updating your tracker…") : t("Mark applied")}
          </button>
        )}
        {a.n && <span className="text-xs text-muted">{appliedGate.hint}</span>}
      </div>
      {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
    </div>
  );
}

function driveVerb(t: T, action: string): string {
  switch (action) {
    case "click":
      return t("Clicked");
    case "type":
      return t("Typed into");
    case "select":
      return t("Selected");
    case "scroll":
      return t("Scrolled");
    case "parse-error":
      return t("Thinking…");
    case "stuck":
      return t("Stuck");
    case "reached_form":
      return t("Reached the form");
    default:
      return action;
  }
}

function DrivePanel({ steps, filling }: { steps: DriveStep[]; filling?: boolean }) {
  const t = useT();
  const last = steps[steps.length - 1];
  return (
    <div className="co-rise">
      <div className="flex flex-col items-center gap-3 py-7 text-center">
        <span className="relative grid size-14 place-items-center">
          <span className="co-orb absolute inset-0 rounded-full bg-brand/30 blur-lg" />
          <span className="co-ring absolute inset-0 rounded-md border-2 border-brand/30 border-t-brand" />
          <MousePointerClick className="size-6 text-brand-text" />
        </span>
        <div className="font-display text-2xl text-landing">{filling ? t("AI is filling the form…") : t("Reaching your form…")}</div>
        <p className="max-w-sm text-sm text-muted">{filling ? t("The AI is driving the real form field-by-field on your machine - it never submits; you review and submit.") : t("The AI is navigating the real application on your machine to reach the form - it never submits.")}</p>
      </div>
      {last?.thumb ? (

        <img src={last.thumb} alt="" className="w-full rounded-lg border border-border" />
      ) : (
        <div className="co-skel h-56 w-full rounded-lg" />
      )}
      {steps.length > 0 && (
        <ol className="mt-3 space-y-1.5 rounded-lg border border-border/70 bg-surface/70 p-3">
          {steps.map((s, i) => (
            <li key={i} className={cn("flex items-center gap-2 text-xs", i === steps.length - 1 ? "text-foreground" : "text-muted")}>
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-soft text-[10px] font-semibold text-brand-text">{s.turn}</span>
              <span className="shrink-0 font-medium">{driveVerb(t, s.action)}</span>
              <span className="truncate text-faint">{s.detail}</span>
              
              {s.note &&
                (s.refusal === "submit-control" ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-emerald-800 dark:text-emerald-400">
                    <ShieldCheck className="size-3" /> {s.note}
                  </span>
                ) : (
                  <span className="shrink-0 text-amber-500">· {s.note}</span>
                ))}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ApplyIssues({ issues }: { issues: ApplyIssue[] }) {
  const t = useT();
  if (!issues.length) return null;
  const warns = issues.filter((i) => i.level === "warn" || i.level === "block");
  const infos = issues.filter((i) => i.level === "info");
  return (
    <div className="mb-4 space-y-2">
      {warns.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-amber-800 dark:text-amber-400">
            <AlertTriangle className="size-4" /> {t("A few things to check")}
          </div>
          <ul className="space-y-1 text-xs text-amber-800/90 dark:text-amber-300/90">
            {warns.map((i, k) => (
              <li key={k} className="flex gap-1.5">
                <span className="mt-px text-amber-500">•</span> {i.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {infos.map((i, k) => (
        <div key={k} className="flex items-center gap-1.5 text-xs text-muted">
          <Info className="size-3.5 shrink-0 text-faint" /> {i.message}
        </div>
      ))}
    </div>
  );
}

function PhaseRail({ phase }: { phase: number }) {
  const t = useT();
  const steps = [
    { label: t("Reading form"), icon: ScanLine },
    { label: t("Drafting answers"), icon: PenLine },
    { label: t("Review & submit"), icon: CheckCircle2 },
  ];
  return (
    <div className="mb-6 flex items-center gap-2.5">
      {steps.map((s, i) => {
        const Icon = s.icon;
        const state = i < phase ? "done" : i === phase ? "active" : "todo";
        return (
          <Fragment key={i}>
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "relative grid size-6 place-items-center rounded-md border transition-colors",
                  state === "done" && "border-brand bg-brand text-brand-foreground",
                  state === "active" && "border-brand text-brand-text",
                  state === "todo" && "border-border text-faint",
                )}
              >
                {state === "done" ? <Check className="size-3.5" /> : <Icon className="size-3.5" />}
                {state === "active" && <span className="absolute inset-0 -z-10 rounded-full bg-brand/30" />}
              </span>
              <span className={cn("hidden text-xs font-medium sm:inline", i <= phase ? "text-foreground" : "text-faint")}>{s.label}</span>
            </div>
            {i < steps.length - 1 && (
              <span className="relative h-px flex-1 overflow-hidden rounded bg-border">
                <span className={cn("absolute inset-y-0 left-0 bg-brand transition-all duration-700", i < phase ? "w-full" : "w-0")} />
              </span>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

function rotatingStatusCopy(t: T, index: number): string {
  switch (index) {
    case 0:
      return t("Reading your CV…");
    case 1:
      return t("Reading the role and company…");
    case 2:
      return t("Matching your experience to each question…");
    case 3:
      return t("Writing every answer in your own voice…");
    default:
      return t("Flagging anything that needs your call…");
  }
}
function RotatingStatus() {
  const t = useT();
  const [i, setI] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setI((n) => (n + 1) % 5), 2800);
    return () => clearInterval(timer);
  }, []);
  return (
    <div key={i} className="co-rise truncate text-xs text-muted">
      {rotatingStatusCopy(t, i)}
    </div>
  );
}

function ProcessingHero({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="co-rise flex flex-col items-center gap-3 py-14 text-center">
      <span className="relative grid size-16 place-items-center">
        <span className="co-orb absolute inset-0 rounded-full bg-brand/30 blur-lg" />
        <span className="co-ring absolute inset-0 rounded-md border-2 border-brand/30 border-t-brand" />
        <Target className="size-7 text-brand-text" />
      </span>
      <div className="font-display text-3xl text-landing">{title}</div>
      <p className="max-w-sm text-sm text-muted">{subtitle}</p>
    </div>
  );
}

function FieldSkeleton() {
  return (
    <div className="co-rise space-y-3 rounded-lg border border-border/70 bg-surface/70 p-5" style={{ animationDelay: "120ms" }}>
      {[64, 80, 48, 72, 56].map((w, i) => (
        <div key={i} className="space-y-2">
          <div className="co-skel h-3" style={{ width: `${w}px` }} />
          <div className="co-skel h-9 w-full" />
        </div>
      ))}
    </div>
  );
}

function FileNotice({ label, cvAttached }: { label: string; cvAttached: boolean }) {
  const notice = resumeFieldNotice({ label, cvAttached });
  if (notice.claim) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-400">
        <FileCheck2 className="size-4 shrink-0" /> {notice.text}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted">
      <Paperclip className="size-4 shrink-0" /> {notice.text}
    </div>
  );
}

function FieldRow({
  field: f,
  value,
  needs,
  reason,
  index,
  drafting,
  cvAttached,
  onChange,
}: {
  field: ApplyField;
  value: string;
  needs: boolean;
  
  reason?: string;
  index: number;
  drafting: boolean;
  cvAttached: boolean;
  onChange: (v: string) => void;
}) {
  const t = useT();
  const controlId = useId();
  const confirmationId = `${controlId}-confirmation`;
  const reasonId = `${controlId}-reason`;
  const describedBy = [needs ? confirmationId : null, reason ? reasonId : null].filter(Boolean).join(" ");

  const controlProps = {
    id: controlId,
    "aria-required": f.required || undefined,
    "aria-describedby": describedBy || undefined,
  };
  const labelText = f.label || t("Untitled field");

  const prev = useRef(value);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!prev.current && value) {
      setFlash(true);

      const timer = setTimeout(() => setFlash(false), 2300);
      prev.current = value;
      return () => clearTimeout(timer);
    }
    prev.current = value;
  }, [value]);

  const base = cn(
    "w-full rounded-lg border bg-surface/60 px-3 py-2 text-sm outline-none transition focus:border-brand/60 focus:ring-2 focus:ring-brand/20",
    needs ? "border-amber-500/50" : "border-border",
  );

  const writing = drafting && !value && f.type !== "file";
  return (
    <div className={flash ? "co-flash" : ""} style={flash ? { animationDelay: `${Math.min(index * 70, 900)}ms` } : undefined}>
      <div className="mb-1.5 flex items-center gap-1 text-sm font-medium">
        {f.type === "file" || f.type === "checkbox" ? (
          <span className={f.label ? undefined : "text-faint"}>{labelText}</span>
        ) : (
          <label htmlFor={controlId} className={f.label ? undefined : "text-faint"}>{labelText}</label>
        )}
        {f.required && <Asterisk aria-hidden="true" className="size-3 text-brand-text" />}
        {needs && <span id={confirmationId} className="ml-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-400">{t("you confirm")}</span>}
      </div>
      {reason && <p id={reasonId} className="mb-1.5 text-xs text-amber-800 dark:text-amber-400">{reason}</p>}
      {writing ? (
        <div className={cn("co-skel", f.type === "textarea" ? "h-[68px]" : "h-9")} />
      ) : f.type === "textarea" ? (
        <textarea {...controlProps} rows={3} maxLength={f.maxLength} value={value} onChange={(e) => onChange(e.target.value)} placeholder={needs ? t("You fill this one.") : "…"} className={cn(base, "resize-none")} />
      ) : (f.type === "select" || f.type === "radio") && f.options && f.options.length > 0 ? (
        <select {...controlProps} value={value} onChange={(e) => onChange(e.target.value)} className={base}>
          <option value="">{t("Choose…")}</option>
          {f.options.map((o, i) => (
            <option key={i} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : f.type === "checkbox" ? (
        <label className="flex items-center gap-2 text-sm text-muted">
          <input {...controlProps} type="checkbox" checked={value === "true" || value === "yes"} onChange={(e) => onChange(e.target.checked ? "true" : "")} className="size-4 accent-brand" /> {f.label || t("Yes")}
        </label>
      ) : f.type === "file" ? (
        <FileNotice label={f.label} cvAttached={cvAttached} />
      ) : (
        <input {...controlProps} type={["email", "tel", "url", "number", "date"].includes(f.type) ? f.type : "text"} maxLength={f.maxLength} value={value} onChange={(e) => onChange(e.target.value)} placeholder={needs ? t("You fill this one.") : "…"} className={base} />
      )}
    </div>
  );
}
