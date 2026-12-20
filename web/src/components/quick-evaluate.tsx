"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Plus, Target } from "@/components/icons";
import { useJobs } from "@/components/jobs/job-store";
import { CostBadge } from "@/components/cost/cost-badge";
import { EvaluationOptions, useEvaluationOptions } from "@/components/evaluation-options";
import { FULL_EVALUATION } from "@/lib/evaluation-options.mjs";
import { PasteJobForm } from "@/components/paste-job-form";
import { ADD_JOB_TABS, tabForKey } from "@/lib/paste-job.mjs";
import { useT } from "@/components/i18n-provider";
import { AiModelPicker } from "@/components/ai-model-picker";
import { PromptPipelinePicker } from "@/components/prompt-pipeline-picker";
import { alertInfo } from "@/lib/swal";
import type { T } from "@/lib/i18n";

type AddJobTab = "link" | "paste";

function tabLabel(t: T, tab: AddJobTab): string {
  switch (tab) {
    case "link":
      return t("Link");
    case "paste":
      return t("Paste text");
  }
}

export function QuickEvaluate() {
  const t = useT();
  const router = useRouter();
  const { startJob } = useJobs();
  const [url, setUrl] = useState("");
  const [jdText, setJdText] = useState("");
  const [hint, setHint] = useState("");
  const [hintLink, setHintLink] = useState(false);
  const [hintKind, setHintKind] = useState<"info" | "error">("info");
  const [capturing, setCapturing] = useState(false);
  const { sections, setSections } = useEvaluationOptions();
  const [tab, setTab] = useState<AddJobTab>("link");
  const tabRefs = useRef<Record<AddJobTab, HTMLButtonElement | null>>({ link: null, paste: null });
  const tabsId = useId();

  function say(text: string, link = false, kind: "info" | "error" = "info") {
    setHint(text);
    setHintLink(link);
    setHintKind(kind);
  }

  function run() {
    const u = url.trim();
    if (!/^https?:\/\//i.test(u)) {
      say(t("Paste a full job-posting URL (https://…)."), false, "error");
      return;
    }
    const jobId = startJob({ title: t("Evaluate · pasted URL"), subtitle: u, kind: "evaluate", input: u, page: "/", evaluationSections: sections });
    setUrl("");
    say(t("Evaluating - watch it in the Workers tray."));
    if (jobId) {
      void alertInfo(
        "Evaluasi Masuk Antrean",
        "Permintaan evaluasi berhasil masuk ke worker queue. Klik tombol di bawah untuk memantau prosesnya.",
        "Lihat Detail Worker",
      ).then(() => {
        router.push(`/jobs/${jobId}`);
      });
    }
  }

  async function capture() {
    const u = url.trim();
    if (!/^https?:\/\//i.test(u)) {
      say(t("Paste a full job-posting URL (https://…)."), false, "error");
      return;
    }
    setCapturing(true);
    try {
      const res = await fetch("/api/pipeline/capture", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: u, text: jdText }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok: true; appended: boolean; duplicate: boolean; hasText: boolean }
        | { ok: false; error?: string }
        | null;
      if (!data || !data.ok) {
        say((data && !data.ok && data.error) || t("Could not add it to the pipeline."), false, "error");
        return;
      }
      setUrl("");
      setJdText("");
      if (data.duplicate) say(t("Already in your pipeline - nothing changed."), true);
      else say(data.hasText ? t("Added to pipeline - not evaluated, job description saved.") : t("Added to pipeline - not evaluated."), true);
    } catch {
      say(t("Could not reach career-ops to add it to the pipeline."), false, "error");
    } finally {
      setCapturing(false);
    }
  }

  function onTabKey(e: React.KeyboardEvent<HTMLButtonElement>) {
    const next = tabForKey(tab, e.key);
    if (!next) return;
    e.preventDefault();
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="mt-6 rounded-md border border-border bg-surface-hover/50 p-3.5 sm:p-4">
      <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label={t("Add a job by")} className="inline-flex w-fit rounded-md border border-border bg-surface p-0.5">
          {ADD_JOB_TABS.map((tabKey) => (
            <button
              key={tabKey}
              ref={(el) => {
                tabRefs.current[tabKey] = el;
              }}
              type="button"
              role="tab"
              id={`${tabsId}-tab-${tabKey}`}
              aria-selected={tab === tabKey}
              aria-controls={`${tabsId}-panel-${tabKey}`}
              tabIndex={tab === tabKey ? 0 : -1}
              onClick={() => setTab(tabKey)}
              onKeyDown={onTabKey}
              className={`cursor-pointer rounded-sm px-3 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${tab === tabKey ? "bg-brand text-brand-foreground" : "text-muted hover:text-foreground"}`}
            >
              {tabLabel(t, tabKey)}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PromptPipelinePicker slot="job_evaluate" compact />
          <AiModelPicker featureKey="evaluate" compact />
        </div>
      </div>

      <div role="tabpanel" id={`${tabsId}-panel-link`} aria-labelledby={`${tabsId}-tab-link`} hidden={tab !== "link"}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:rounded-md sm:border sm:border-border sm:bg-surface sm:py-1.5 sm:pl-3.5 sm:pr-1.5 sm:focus-within:border-brand/50">
          <div className="flex min-w-0 flex-1 items-center gap-2 max-sm:rounded-md max-sm:border max-sm:border-border max-sm:bg-surface max-sm:px-3 max-sm:py-2 max-sm:focus-within:border-brand/50">
            <Target className="size-4 shrink-0 text-brand-text/70" />
            <input
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (hint) say("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !capturing) run();
              }}
              placeholder={t("Paste a job URL to evaluate…")}
              aria-label={t("Job posting URL")}
              readOnly={capturing}
              className="min-w-0 flex-1 bg-transparent py-1 text-sm text-foreground outline-none placeholder:text-faint"
            />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={capture}
              disabled={capturing}
              title={t("Saves the posting to your Inbox. No evaluation, no tokens. Evaluate it later from the Pipeline.")}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none max-sm:min-h-[40px]"
            >
              {capturing ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
              <span>{t("Add to pipeline")}</span>
            </button>
            <button
              type="button"
              onClick={run}
              disabled={capturing}
              className="flex-1 cursor-pointer rounded-md bg-brand px-4 py-1.5 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none max-sm:min-h-[40px]"
            >
              {t("Evaluate")}
            </button>
          </div>
        </div>
        {hint && hintKind === "error" ? (
          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-destructive" role="alert">
            <AlertTriangle className="size-3.5 shrink-0" /> {hint}
          </p>
        ) : hint && (
          <p className="mt-1.5 text-xs text-faint" role="status">
            {hint}
            {hintLink && (
              <>
                {" "}
                <a href="/pipeline" className="text-brand-text hover:underline">{t("Open the pipeline")}</a>
              </>
            )}
          </p>
        )}
        <details className="mt-2.5">
          <summary className="cursor-pointer text-xs text-brand-text">{t("Paste the job description (optional, for Add to pipeline)")}</summary>
          <textarea
            value={jdText}
            onChange={(e) => setJdText(e.target.value)}
            rows={4}
            placeholder={t("Saved with the posting so a later evaluation can reuse it without opening a browser.")}
            aria-label={t("Job description text")}
            readOnly={capturing}
            className="mt-2 w-full rounded-md border border-border bg-surface p-2.5 text-xs text-foreground outline-none focus:border-brand/50"
          />
        </details>
      </div>

      <div role="tabpanel" id={`${tabsId}-panel-paste`} aria-labelledby={`${tabsId}-tab-paste`} hidden={tab !== "paste"}>
        <PasteJobForm evaluationSections={sections} />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        <CostBadge kind="spend" size="xs" />
        <span className="text-xs text-faint">{t("Evaluation runs on your own AI - your key, your machine.")}</span>
        <span className="text-xs text-faint">{t("Add to pipeline only saves it: no evaluation, no tokens.")}</span>
      </div>
      <details className="mt-2.5">
        <summary className="cursor-pointer text-xs text-brand-text">
          {sections.length === FULL_EVALUATION.length
            ? t("Evaluation options · full evaluation")
            : t("Evaluation options · {n} optional sections", { n: sections.length })}
        </summary>
        <div className="mt-3"><EvaluationOptions sections={sections} onChange={setSections} /></div>
      </details>
    </div>
  );
}
