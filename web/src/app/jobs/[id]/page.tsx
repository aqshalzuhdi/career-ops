"use client";

import { use, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { noMarkdownImages } from "@/lib/markdown-options.mjs";
import { ArrowLeft, Loader2, Wrench, CircleDot, Check, X, CirclePause, RotateCcw, Send, FileText, Sparkles } from "@/components/icons";
import { evaluationGateForJob, isLegacyMissingReportMessage, jobOutputForDisplay } from "@/lib/job-gate.mjs";
import { notFound, useRouter, useSearchParams } from "next/navigation";
import { useJobs } from "@/components/jobs/job-store";
import { AiModelPicker } from "@/components/ai-model-picker";
import { EvaluationGateActions } from "@/components/jobs/evaluation-gate-actions";
import { missingWorker } from "@/lib/job-route.mjs";
import { isInterruptedJob } from "@/lib/jobs-persist.mjs";
import JobLoading from "./loading";
import { BackLink } from "@/components/back-link";
import { pipelineQuery } from "@/lib/pipeline-navigation.mjs";
import { HeroGlow } from "@/components/hero-glow";
import { Badge } from "@/components/ui/badge";
import { CoverAnswers } from "@/components/jobs/cover-answers";
import { JobResultActions } from "@/components/jobs/job-result-actions";
import { useT } from "@/components/i18n-provider";

export default function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { jobs, ready, startJob } = useJobs();
  const t = useT();
  const job = jobs.find((j) => j.id === id);
  const query = pipelineQuery(useSearchParams().toString());
  const pipelineHref = `/pipeline${query ? `?${query}` : ""}`;
  const [customCmd, setCustomCmd] = useState("");

  if (!ready) return <JobLoading />;
  if (missingWorker({ ready, ids: jobs.map((j) => j.id), id })) notFound();
  if (!job) notFound();
  const gate = evaluationGateForJob(job);
  const interrupted = !gate && isInterruptedJob(job);
  const displayOutput = jobOutputForDisplay(job);
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <BackLink href={pipelineHref} className="inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-brand-text">
        <ArrowLeft className="size-4" /> {t("Pipeline")}
      </BackLink>

      <section className=" relative mt-5 overflow-hidden rounded-md border border-border bg-surface px-6 py-7">
        {job.status === "running" && <HeroGlow />}
        <div className="relative z-10">
          <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-faint">
            {job.status === "running" ? (
              <><Loader2 className="size-3 animate-spin text-brand-text" /> {t("working")}</>
            ) : gate || job.status === "gated" ? (
              <><CirclePause className="size-3 text-warning" /> {t("needs review")}</>
            ) : job.status === "done" ? (
              <><Check className="size-3 text-success" /> {t("done")}</>
            ) : interrupted ? (
              <><CirclePause className="size-3 text-warning" /> {t("interrupted")}</>
            ) : (
              <><X className="size-3 text-destructive" /> {t("error")}</>
            )}
          </p>
          <h1 className="mt-2 font-display text-2xl tracking-tight text-landing">{job.title}</h1>
          {job.subtitle && <p className="mt-1 text-sm text-muted">{job.subtitle}</p>}
          {job.status === "done" && job.result?.score != null && (
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <Badge tone={job.result.tone}>{job.result.score}/5</Badge>
              {job.result.summary && <span className="text-sm text-muted">{job.result.summary}</span>}
            </div>
          )}
        </div>
      </section>

      {job.kind === "evaluate" && job.status === "done" && <JobResultActions key={job.id} job={job} query={query} />}

      {job.kind === "pdf" && job.status === "done" && job.input && (() => {
        const pdfCompany = job.title.includes("·") ? job.title.split("·").slice(1).join("·").trim() : "";
        const pdfHref = pdfCompany
          ? `/api/cv-pdf?n=${encodeURIComponent(job.input)}&company=${encodeURIComponent(pdfCompany)}`
          : `/api/cv-pdf?n=${encodeURIComponent(job.input)}`;
        return (
        <div className="mt-4 flex flex-wrap gap-2">
          <a
            href={pdfHref}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-success-border bg-success-soft px-3 py-2 text-sm font-medium text-success hover:bg-success-soft/80"
          >
            <FileText className="size-4" /> {t("View tailored CV")}
          </a>
          <BackLink
            href={`/pipeline/${encodeURIComponent(job.input)}${query ? `?${query}` : ""}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-sm font-medium text-foreground hover:bg-surface-hover"
          >
            {t("Open report")}
          </BackLink>
        </div>
        );
      })()}

      {job.status === "error" && !gate && (
        <section
          aria-label={interrupted ? "Job interrupted" : "Action required"}
          className={`mt-5 rounded-md border p-5 ${interrupted ? "border-warning-border bg-warning-soft/50" : "border-destructive-border bg-destructive-soft/40"}`}
        >
          <h2 className="font-medium text-foreground">
            {interrupted ? "Proses Terjeda (Halaman Dimuat Ulang)" : "Konfirmasi & Tindakan Lanjutan"}
          </h2>
          <p className="mt-1 text-xs text-muted">
            {interrupted
              ? "Koneksi stream terputus saat halaman dimuat ulang sebelum proses selesai. Klik tombol di bawah untuk menjalankan ulang proses ini."
              : "Pilih model AI atau kirim instruksi penyesuaian agar proses dilanjutkan hingga selesai."}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">Model AI:</span>
            <AiModelPicker featureKey="evaluate" compact />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                const nextId = startJob({
                  title: job.title,
                  subtitle: job.subtitle,
                  kind: job.kind || "evaluate",
                  input: job.input || "",
                  page: job.page,
                  evaluationSections: job.evaluationSections,
                  overrideGate: true,
                });
                if (nextId) router.push(`/jobs/${nextId}`);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-2 text-xs font-medium text-brand-foreground hover:bg-brand-200"
            >
              <RotateCcw className="size-3.5" /> {interrupted ? "Jalankan Ulang" : "Retry & Lanjutkan"}
            </button>
            {job.kind === "pdf" && (
              <button
                type="button"
                onClick={() => {
                  const nextId = startJob({
                    title: job.title,
                    subtitle: job.subtitle,
                    kind: "pdf",
                    input: job.input || "",
                    page: job.page,
                    overrideGate: true,
                    extraInstruction: "Ensure every experience entry strictly uses company, role, and dates from the uploaded CV (cv.md) and fix any incomplete fields.",
                  });
                  if (nextId) router.push(`/jobs/${nextId}`);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-brand/40 bg-brand-soft px-3 py-2 text-xs font-medium text-brand-text hover:bg-brand/20"
              >
                <Sparkles className="size-3.5" /> Sesuaikan Otomatis dari CV
              </button>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={customCmd}
              onChange={(e) => setCustomCmd(e.target.value)}
              placeholder="Ketik konfirmasi atau instruksi untuk AI..."
              className="min-w-[220px] flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-xs outline-none focus:border-brand/50"
            />
            <button
              type="button"
              disabled={!customCmd.trim()}
              onClick={() => {
                const nextId = startJob({
                  title: job.title,
                  subtitle: job.subtitle,
                  kind: job.kind || "evaluate",
                  input: job.input || "",
                  page: job.page,
                  evaluationSections: job.evaluationSections,
                  overrideGate: true,
                  extraInstruction: customCmd.trim(),
                });
                if (nextId) router.push(`/jobs/${nextId}`);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
            >
              <Send className="size-3.5" /> Kirim & Jalankan
            </button>
          </div>
        </section>
      )}

      {gate && (
        <section aria-label={t("Evaluation needs review")} className="mt-5 rounded-md border border-warning-border bg-warning-soft p-5">
          <h2 className="font-medium text-foreground">{gate.confirmationRequired ? t("Review your conditions before continuing") : t("Evaluation stopped by your conditions")}</h2>
          <p className="mt-2 text-sm text-muted">{gate.message}</p>
          <p className="mt-2 text-sm text-muted">
            {gate.legacy ? t("The saved output records an evaluation stop. The earlier run's process exit could not be verified; its technical details are kept below.") : t("No score or evaluation report was created. Your conditions were kept.")}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">Model AI:</span>
            <AiModelPicker featureKey="evaluate" compact />
          </div>
          <EvaluationGateActions
            jobId={job.id}
            pipelineId={job.pipelineId}
            cvSource={job.cvSource}
            title={job.title}
            subtitle={job.subtitle}
            input={job.input}
            page={job.page}
            evaluationSections={job.evaluationSections}
            gateMessage={gate.message}
          />
          {gate.legacy && (
            <details className="mt-3 text-sm text-muted">
              <summary className="cursor-pointer font-medium">{t("Earlier run details")}</summary>
              <p className="mt-2 break-words">{job.steps.at(-1)?.label}</p>
            </details>
          )}
        </section>
      )}

      <ol className="mt-6 space-y-2">
        {job.steps.map((s, i) => (
          <li key={i} className="flex items-start gap-2.5 text-sm">
            {s.kind === "tool" ? (
              <Wrench className="mt-0.5 size-3.5 shrink-0 text-brand-text" />
            ) : (
              <CircleDot className="mt-0.5 size-3.5 shrink-0 text-faint" />
            )}
            <span className={s.kind === "tool" ? "font-medium" : "text-muted"}>
              {gate?.legacy && isLegacyMissingReportMessage(s.label)
                ? t("Earlier run returned no report. Review the recorded stop and technical details above.")
                : s.kind === "tool" ? t("Using {label}", { label: s.label }) : s.label}
            </span>
          </li>
        ))}
        {job.status === "running" && (
          <li className="flex items-center gap-2.5 text-sm text-muted">
            <Loader2 className="size-3.5 animate-spin text-brand-text" /> {t("thinking…")}
          </li>
        )}
      </ol>

      {job.kind === "cover" && <CoverAnswers brief={job.brief} />}

      {job.text && (
        <div className="mt-8">
          <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">{t("Output")}</h2>
          <div className="report-prose mt-3 rounded-md border border-border bg-surface p-5">
            <ReactMarkdown remarkPlugins={[remarkGfm]} {...noMarkdownImages}>{displayOutput}</ReactMarkdown>
          </div>
          {displayOutput !== job.text && (
            <details className="mt-3 text-sm text-muted">
              <summary className="cursor-pointer font-medium">{t("Raw worker output")}</summary>
              <pre className="mt-2 whitespace-pre-wrap break-words rounded-md border border-border p-3 text-xs">{job.text}</pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
