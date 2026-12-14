"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bot, CirclePause, Loader2, Play, RefreshCw } from "lucide-react";
import { AiModelPicker } from "@/components/ai-model-picker";
import { AssistantConsole } from "@/components/assistant-console";
import { useJobs } from "@/components/jobs/job-store";
import { evaluationGateForJob } from "@/lib/job-gate.mjs";
import { useT } from "@/components/i18n-provider";

export function PipelineDetailTools({
  id,
  company,
  role,
  applyUrl,
  hasReport,
  currentStatus,
}: {
  id: string;
  company: string;
  role: string;
  applyUrl: string;
  hasReport: boolean;
  currentStatus: string;
}) {
  const t = useT();
  const router = useRouter();
  const { jobs, startJob } = useJobs();
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [overrideGate, setOverrideGate] = useState(false);

  const matchingJobs = useMemo(() => {
    const target = applyUrl.trim();
    return jobs
      .filter((j) => j.kind === "evaluate" && (
        (target && j.input === target) ||
        j.page === `/pipeline/${id}`
      ))
      .sort((a, b) => b.startedAt - a.startedAt);
  }, [jobs, applyUrl, id]);

  const latestJob = matchingJobs[0] ?? null;
  const gatedJob = latestJob ? evaluationGateForJob(latestJob) : null;
  const isRunning = latestJob?.status === "running";

  function runEvaluation(forceOverride = overrideGate) {
    const input = applyUrl.trim();
    if (!input) return;
    const nextId = startJob({
      title: t("Evaluate · {company}", { company: company || `#${id}` }),
      subtitle: role || undefined,
      kind: "evaluate",
      input,
      page: `/pipeline/${id}`,
      overrideGate: forceOverride,
    });
    if (nextId) router.push(`/jobs/${nextId}`);
  }

  function openEmbeddedAssistant(message?: string) {
    setAssistantOpen(true);
    if (message) {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent("co-pipeline-assistant", { detail: { message } }));
      }, 120);
    }
  }

  const embeddedContext = [
    `PIPELINE DETAIL CONTEXT: Application #${id} (${company}${role ? ` - ${role}` : ""}).`,
    currentStatus ? `Current status: ${currentStatus}.` : "",
    applyUrl ? `Posting URL: ${applyUrl}.` : "",
    gatedJob ? `Latest evaluation stopped at gate (${gatedJob.reason}): ${gatedJob.message}` : "",
  ].filter(Boolean).join(" ");

  const embeddedSuggestions = useMemo(() => {
    const list: { label: string; send: string }[] = [];
    if (gatedJob) {
      list.push({
        label: t("Review conditions"),
        send: `Review why evaluation #${id} (${company}) stopped with: "${gatedJob.message}". Should I adjust my conditions or continue evaluating?`,
      });
    }
    if (hasReport) {
      list.push({ label: t("Why this score?"), send: `Walk me through why application #${id} (${company}) scored the way it did.` });
      list.push({ label: t("Should I apply?"), send: `Given my profile, should I apply to #${id} (${company})?` });
      list.push({ label: t("Draft a cover letter"), send: `Draft a short cover letter for #${id} (${company}).` });
    } else if (applyUrl) {
      list.push({ label: t("Evaluate this role"), send: `Evaluate ${applyUrl} for me.` });
    }
    return list;
  }, [gatedJob, hasReport, applyUrl, id, company, t]);

  return (
    <div className="mt-5 space-y-4 print:hidden">
      <div className="flex flex-wrap items-center gap-2.5 rounded-md border border-border bg-surface px-4 py-3">
        <span className="text-xs font-medium text-muted">{t("Evaluate")}</span>
        <AiModelPicker featureKey="evaluate" compact />
        {applyUrl ? (
          <>
            <label className="inline-flex items-center gap-1.5 text-xs text-muted">
              <input
                type="checkbox"
                checked={overrideGate}
                onChange={(e) => setOverrideGate(e.target.checked)}
                className="accent-brand"
              />
              {t("Bypass conditions")}
            </label>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => runEvaluation(overrideGate)}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-50"
            >
              {isRunning ? <Loader2 className="size-3.5 animate-spin" /> : hasReport ? <RefreshCw className="size-3.5" /> : <Play className="size-3.5" />}
              {isRunning ? t("Evaluating…") : hasReport ? t("Re-evaluate") : t("Evaluate")}
            </button>
          </>
        ) : (
          <span className="text-xs text-faint">{t("No posting URL on this row.")}</span>
        )}
        {latestJob && (
          <Link href={`/jobs/${latestJob.id}`} className="text-xs text-brand-text hover:underline">
            {isRunning ? t("View worker") : t("Last worker log")}
          </Link>
        )}
        <button
          type="button"
          onClick={() => setAssistantOpen((v) => !v)}
          aria-expanded={assistantOpen}
          className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand/40 hover:text-brand-text"
        >
          <Bot className="size-3.5 text-brand-text" />
          {assistantOpen ? t("Hide assistant") : t("Pipeline assistant")}
        </button>
      </div>

      {gatedJob && latestJob && (
        <section aria-label={t("Evaluation needs review")} className="rounded-md border border-warning-border bg-warning-soft p-4">
          <div className="flex items-start gap-2.5">
            <CirclePause className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-medium text-foreground">
                {gatedJob.confirmationRequired ? t("Review your conditions before continuing") : t("Evaluation stopped by your conditions")}
              </h2>
              <p className="mt-1 text-xs text-muted">{gatedJob.message}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {applyUrl && (
                  <button
                    type="button"
                    onClick={() => runEvaluation(true)}
                    className="rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground transition-colors hover:bg-brand-200"
                  >
                    {t("Continue evaluation anyway")}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEmbeddedAssistant(`Review why evaluation #${id} (${company}) stopped: "${gatedJob.message}". Help me decide whether to continue.`)}
                  className="rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
                >
                  {t("Open assistant to review")}
                </button>
                <Link href={`/jobs/${latestJob.id}`} className="text-xs text-brand-text hover:underline">
                  {t("Worker log")}
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}

      {assistantOpen && (
        <AssistantConsole
          embedded
          defaultOpen
          embeddedContext={embeddedContext}
          embeddedSuggestions={embeddedSuggestions}
          onClose={() => setAssistantOpen(false)}
          className="h-[520px]"
        />
      )}
    </div>
  );
}
