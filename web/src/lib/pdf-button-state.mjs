import { cvDiskState } from "./cv-disk-state.mjs";

export function pdfJobRefreshesReport(detail, n) {
  return Boolean(n && detail && detail.kind === "pdf" && detail.input === n);
}

export function pdfButtonState(job, onDisk) {
  if (job?.status === "running") return { kind: "running", jobId: job.id };
  const failure = job?.status === "error" ? { jobId: job.id, reason: failureReason(job) } : null;
  const disk = cvDiskState({ onDisk, jobFinished: job?.status === "done" });
  return { kind: disk.exists ? "ready" : "idle", failure };
}

export function coverDraftButtonState(job) {
  if (job?.status !== "done") return pdfButtonState(job, false);
  const score = job.result?.score;
  if (typeof score !== "number" || !Number.isFinite(score) || score < 2) {
    return {
      kind: "idle",
      failure: {
        jobId: job.id,
        reason: job.result?.summary || "The cover run finished without a usable draft.",
      },
    };
  }
  return { kind: "ready", failure: null };
}

function failureReason(job) {
  const last = job.steps.findLast((s) => s.kind === "status");
  return last?.label || "The run stopped before it finished.";
}
