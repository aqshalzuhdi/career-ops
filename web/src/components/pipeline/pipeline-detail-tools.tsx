"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bot, CirclePause, Loader2, Paperclip, Play, RefreshCw, X } from "@/components/icons";
import { AiModelPicker } from "@/components/ai-model-picker";
import { AssistantConsole } from "@/components/assistant-console";
import { useJobs } from "@/components/jobs/job-store";
import { EvaluationGateActions } from "@/components/jobs/evaluation-gate-actions";
import { evaluationGateForJob } from "@/lib/job-gate.mjs";
import { useT } from "@/components/i18n-provider";

export function PipelineDetailTools({
  id,
  company,
  role,
  applyUrl,
  hasReport,
  hasTailoredCv: initialHasTailoredCv = false,
  currentStatus,
}: {
  id: string;
  company: string;
  role: string;
  applyUrl: string;
  hasReport: boolean;
  hasTailoredCv?: boolean;
  currentStatus: string;
}) {
  const t = useT();
  const router = useRouter();
  const { jobs, startJob } = useJobs();
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [overrideGate, setOverrideGate] = useState(false);
  const [customUrl, setCustomUrl] = useState("");
  const [cvSource, setCvSource] = useState<"cv_md" | "tailored_cv" | "upload">("cv_md");
  const [hasTailoredCv, setHasTailoredCv] = useState(initialHasTailoredCv);
  const [uploadedCv, setUploadedCv] = useState<{ filename: string } | null>(null);
  const [uploadingCv, setUploadingCv] = useState(false);
  const [cvRefError, setCvRefError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/pipeline/${encodeURIComponent(id)}/cv-ref?company=${encodeURIComponent(company)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !data) return;
        setHasTailoredCv(Boolean(data.hasTailoredCv || initialHasTailoredCv));
        setUploadedCv(data.uploaded?.filename ? { filename: data.uploaded.filename } : null);
        if (data.source === "tailored_cv" || data.source === "upload" || data.source === "cv_md") {
          setCvSource(data.source);
        }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [id, company, initialHasTailoredCv]);

  async function saveCvSource(next: "cv_md" | "tailored_cv" | "upload") {
    setCvRefError(null);
    setCvSource(next);
    try {
      const res = await fetch(`/api/pipeline/${encodeURIComponent(id)}/cv-ref`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: next, company }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setCvRefError(err.error || "Gagal menyimpan referensi CV.");
      }
    } catch {
      setCvRefError("Gagal menghubungi server.");
    }
  }

  async function uploadCvAttachment(file: File | undefined) {
    if (!file) return;
    setCvRefError(null);
    setUploadingCv(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("company", company);
      const res = await fetch(`/api/pipeline/${encodeURIComponent(id)}/cv-ref`, {
        method: "POST",
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCvRefError(data.error || "Gagal mengunggah file CV.");
        return;
      }
      setUploadedCv(data.uploaded?.filename ? { filename: data.uploaded.filename } : { filename: file.name });
      setHasTailoredCv(Boolean(data.hasTailoredCv || hasTailoredCv));
      setCvSource("upload");
    } catch {
      setCvRefError("Gagal mengunggah file CV.");
    } finally {
      setUploadingCv(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function clearUploadedCv() {
    setCvRefError(null);
    try {
      const res = await fetch(`/api/pipeline/${encodeURIComponent(id)}/cv-ref`, { method: "DELETE" });
      if (res.ok) {
        setUploadedCv(null);
        setCvSource("cv_md");
      }
    } catch {
      setCvRefError("Gagal menghapus lampiran CV.");
    }
  }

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
    const input = (applyUrl.trim() || customUrl.trim() || `pipeline:${id}`);
    const nextId = startJob({
      title: t("Evaluate · {company}", { company: company || `#${id}` }),
      subtitle: role || undefined,
      kind: "evaluate",
      input,
      page: `/pipeline/${id}`,
      pipelineId: id,
      cvSource,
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
        {!applyUrl && (
          <input
            type="url"
            value={customUrl}
            onChange={(e) => setCustomUrl(e.target.value)}
            placeholder="URL lowongan opsional (kosong = pakai JD tersimpan)"
            aria-label="URL lowongan opsional"
            className="h-7 min-w-[180px] max-w-full flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground placeholder:text-faint outline-none focus:border-brand/50 sm:max-w-xs"
          />
        )}
        <div className="inline-flex items-center gap-1.5">
          <select
            aria-label="Referensi CV"
            value={cvSource}
            onChange={(e) => void saveCvSource(e.target.value as "cv_md" | "tailored_cv" | "upload")}
            className="h-7 max-w-[220px] truncate rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:border-brand/50"
          >
            <option value="cv_md">CV: CV utama</option>
            <option value="tailored_cv" disabled={!hasTailoredCv}>
              {hasTailoredCv ? "CV: Tailored CV" : "CV: Tailored CV (belum ada)"}
            </option>
            {uploadedCv && (
              <option value="upload">CV: {uploadedCv.filename}</option>
            )}
          </select>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.md,.markdown,.txt,.tex"
            className="hidden"
            onChange={(e) => void uploadCvAttachment(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={uploadingCv}
            onClick={() => fileInputRef.current?.click()}
            title="Unggah lampiran CV sendiri (PDF, MD, TXT, TeX)"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs text-muted transition-colors hover:border-brand/40 hover:text-foreground disabled:opacity-50"
          >
            {uploadingCv ? <Loader2 className="size-3 animate-spin" /> : <Paperclip className="size-3" />}
            <span>{uploadedCv ? "Ganti CV" : "Lampirkan CV"}</span>
          </button>
          {uploadedCv && (
            <button
              type="button"
              onClick={() => void clearUploadedCv()}
              title="Hapus lampiran CV"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-background text-muted transition-colors hover:border-destructive/40 hover:text-destructive"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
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

      {cvRefError && <p className="text-xs text-destructive">{cvRefError}</p>}

      {gatedJob && latestJob && (
        <section aria-label={t("Evaluation needs review")} className="rounded-md border border-warning-border bg-warning-soft p-4">
          <div className="flex items-start gap-2.5">
            <CirclePause className="mt-0.5 size-4 shrink-0 text-warning" />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-medium text-foreground">
                {gatedJob.confirmationRequired ? t("Review your conditions before continuing") : t("Evaluation stopped by your conditions")}
              </h2>
              <p className="mt-1 text-xs text-muted">{gatedJob.message}</p>
              <EvaluationGateActions
                jobId={latestJob.id}
                pipelineId={id}
                cvSource={cvSource}
                title={t("Evaluate · {company}", { company: company || `#${id}` })}
                subtitle={role || undefined}
                input={applyUrl || `pipeline:${id}`}
                page={`/pipeline/${id}`}
                gateMessage={gatedJob.message}
                onOpenAssistant={openEmbeddedAssistant}
                compact
              />
              <div className="mt-2">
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
