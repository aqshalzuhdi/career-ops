import { classifyEvaluationGate, EVALUATION_GATE_REASONS, stripEvaluationGate } from "./evaluation-gate.mjs";

const MISSING_REPORT = /^This evaluation didn't produce a report to save, so it isn't in your tracker - re-run it to verify\.\s*\(The agent emitted no <<report-md>> envelope, so there is no report to save\.\)$/;
const OTHER_FAILURE = /connection (?:error|ended)|interrupted|timed? out|timeout|selected model is at capacity|no cli configured|(?:cli|worker|process) (?:failed|exited)|^codex:\s|^error:/i;

export function isLegacyMissingReportMessage(message) {
  return typeof message === "string" && MISSING_REPORT.test(message);
}

export function evaluationGateForJob(job) {
  if (!job || job.kind !== "evaluate" || job.reportN != null || job.result?.score != null) return null;
  if (job.status === "gated") {
    const gate = job.gate;
    if (!gate || !EVALUATION_GATE_REASONS.includes(gate.reason)
        || typeof gate.message !== "string" || !gate.message.trim()
        || typeof gate.confirmationRequired !== "boolean") return null;
    return { reason: gate.reason, message: gate.message, confirmationRequired: gate.confirmationRequired };
  }
  if (job.status !== "error" || !Array.isArray(job.steps)) return null;
  const last = job.steps.at(-1);
  if (last?.kind !== "status" || !isLegacyMissingReportMessage(last.label)) return null;
  if (job.steps.slice(0, -1).some(step => step?.kind === "status" && OTHER_FAILURE.test(String(step.label || "")))) return null;
  const gate = classifyEvaluationGate(job.text);
  return gate ? { ...gate, legacy: true } : null;
}

export function jobStateLabel(job) {
  if (evaluationNeedsReview(job)) return "Needs review";
  return job?.status === "done" ? "Completed" : job?.status === "error" ? "Failed" : "Running";
}

export function evaluationNeedsReview(job) {
  return job?.status === "gated" || Boolean(evaluationGateForJob(job));
}

export function jobOutputForDisplay(job) {
  const text = typeof job?.text === "string" ? job.text : "";
  return stripEvaluationGate(text);
}

export function isClearableJob(job) {
  return job.status !== "running" && job.status !== "gated" && !evaluationGateForJob(job);
}
