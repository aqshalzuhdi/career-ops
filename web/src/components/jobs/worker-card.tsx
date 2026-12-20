"use client";

import { useEffect, useState } from "react";
import { Check, X, Loader2, AlertTriangle, CirclePause } from "@/components/icons";
import type { Job } from "@/components/jobs/job-store";
import { workerIdentity } from "@/lib/worker-feedback.mjs";
import { evaluationGateForJob, jobStateLabel } from "@/lib/job-gate.mjs";
import { jobErrorHint } from "@/lib/job-error-hint.mjs";
import { cn } from "@/lib/cn";
import { isFencingNotice } from "@/lib/cli-fencing.mjs";
import { useT } from "@/components/i18n-provider";
import type { T } from "@/lib/i18n";

function humanizeStep(t: T, label: string): string {
  switch (label) {
    case "WebFetch":
      return t("Reading the posting");
    case "WebSearch":
      return t("Searching the web");
    case "Read":
      return t("Reading your CV & profile");
    case "Glob":
    case "Grep":
      return t("Looking through your files");
    case "Write":
      return t("Writing the report");
    case "Edit":
    case "NotebookEdit":
      return t("Updating the report");
    case "Bash":
      return t("Saving to your tracker");
    case "TodoWrite":
      return t("Planning the steps");
    case "Task":
      return t("Working");
    default:
      return label;
  }
}

function fencingNotice(job: Job): string | undefined {
  return job.steps.find((s) => isFencingNotice(s.label))?.label;
}

const fmtElapsed = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const fmtTokens = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`);

function useElapsed(running: boolean, startedAt: number): number {
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running, startedAt]);
  return Math.max(0, now - startedAt);
}

export const TONE = {
  good: { bar: "bg-success/70", chip: "bg-success-soft text-success", icon: "text-success" },
  warn: { bar: "bg-warning/70", chip: "bg-warning-soft text-warning", icon: "text-warning" },
  bad: { bar: "bg-destructive/70", chip: "bg-destructive-soft text-destructive", icon: "text-destructive" },
  muted: { bar: "bg-surface-hover", chip: "bg-surface-hover text-muted", icon: "text-muted" },
} as const;

export function pillTone(j: Job): keyof typeof TONE {
  if (j.status === "gated" || evaluationGateForJob(j)) return "warn";
  if (j.status === "error") return "bad";
  if (j.status === "done") return j.result?.tone ?? "muted";
  return "muted";
}

export function WorkerCard({
  job,
  variant = "tray",
  trailing,
}: {
  job: Job;
  variant?: "tray" | "inline";
  trailing?: React.ReactNode;
}) {
  const t = useT();
  const gate = evaluationGateForJob(job);
  const tone = TONE[pillTone(job)];
  const running = job.status === "running";
  const elapsed = useElapsed(running, job.startedAt);
  const rawLast = job.steps[job.steps.length - 1]?.label;
  const last = rawLast ? humanizeStep(t, rawLast) : undefined;
  const bottom = gate?.message || (job.status === "done" && job.result?.summary ? job.result.summary : last);
  const inline = variant === "inline";
  const hasScore = job.status === "done" && job.result?.score != null;
  const errorHint = jobErrorHint(job);
  const fencing = fencingNotice(job);
  const tokens = job.status === "done" || job.status === "gated" ? job.cost?.tokens ?? 0 : 0;

  return (
    <div role="group" aria-label={workerIdentity(job)} className={cn("min-w-0 overflow-hidden", inline && "rounded-md border border-border bg-surface p-2.5")}>
      <div className="flex min-w-0 items-center gap-2">
        {job.status === "running" ? (
          <Loader2 className="size-3 shrink-0 animate-spin text-brand-text" />
        ) : gate || job.status === "gated" ? (
          <CirclePause className="size-3 shrink-0 text-warning" />
        ) : job.status === "error" ? (
          <AlertTriangle className={cn("size-3 shrink-0", tone.icon)} />
        ) : (
          <Check className={cn("size-3 shrink-0", tone.icon)} />
        )}
        <span className={cn("min-w-0 truncate font-medium", inline ? "text-sm" : "text-xs")}>{job.title}</span>
        {hasScore && (
          <span
            className={cn(
              "ml-auto shrink-0 rounded px-1 py-0.5 font-semibold tabular-nums",
              inline ? "text-xs" : "text-[10px]",
              tone.chip,
            )}
          >
            {job.result!.score}
          </span>
        )}
        {trailing != null && (
          <span className={cn("shrink-0", hasScore ? "ml-1" : "ml-auto")}>{trailing}</span>
        )}
      </div>
      <div className={cn("mt-1 truncate text-muted", inline ? "text-xs" : "text-[10px]")}>
        {job.subtitle && <span>{job.subtitle} · </span>}{jobStateLabel(job)}
      </div>
      <div className={cn("mt-1.5 w-full overflow-hidden rounded-sm bg-surface-hover", inline ? "h-1.5" : "h-1")}>
        {job.status === "running" ? (
          <div className="job-indeterminate h-full w-full" />
        ) : (
          <div className={cn("h-full w-full rounded-md", tone.bar)} />
        )}
      </div>
      {(bottom || running) && (
        <div className={cn("mt-1 truncate text-faint", inline ? "text-xs" : "text-[10px]")}>
          {running ? `${last ?? t("Working")} · ${fmtElapsed(elapsed)}` : bottom}
        </div>
      )}
      {errorHint && (
        <div className={cn("mt-1 break-words [overflow-wrap:anywhere] text-warning", inline ? "text-xs" : "line-clamp-2 text-[10px]")}>
          {errorHint.text}
        </div>
      )}
      {fencing && (
        <div className={cn("mt-1 break-words [overflow-wrap:anywhere] text-warning", inline ? "text-xs" : "line-clamp-2 text-[10px]")}>
          {fencing}
        </div>
      )}
      {tokens > 0 && (
        <div className={cn("mt-1 text-faint tabular-nums", inline ? "text-xs" : "text-[10px]")}>
          {t("{count} tokens", { count: fmtTokens(tokens) })}{job.cost?.usd != null ? ` · $${job.cost.usd.toFixed(2)}` : ""}
        </div>
      )}
    </div>
  );
}

export { X as DismissIcon };
