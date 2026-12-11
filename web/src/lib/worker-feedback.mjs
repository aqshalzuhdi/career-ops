import { evaluationGateForJob, jobStateLabel } from "./job-gate.mjs";

export function workerIdentity(job) {
  return [job.title, job.subtitle].filter(Boolean).join(" · ");
}

export function workerDetailsLabel(job) {
  return `Open worker: ${workerIdentity(job)} - ${jobStateLabel(job)}`;
}

export function workerBatchSummary(jobs, total = jobs.length) {
  const counts = [
    ["running", jobs.filter((j) => j.status === "running").length],
    ["completed", jobs.filter((j) => j.status === "done").length],
    ["needs review", jobs.filter((j) => j.status === "gated" || evaluationGateForJob(j)).length],
    ["failed", jobs.filter((j) => j.status === "error" && !evaluationGateForJob(j)).length],
    ["unavailable", Math.max(0, total - jobs.length)],
  ];
  return counts.filter(([, count]) => count).map(([state, count]) => `${count} ${state}`).join(", ");
}

export function createWorkerFeedback(publish, { schedule = setTimeout, cancel = clearTimeout, delay = 500 } = {}) {
  const seen = new Set();
  
  let pending = [];
  
  let timer;
  let disposed = false;
  return {
    
    push(job) {
      if (disposed || !["done", "error", "gated"].includes(job.status)) return;
      const key = `${job.id}:${job.status}`;
      if (seen.has(key)) return;
      seen.add(key);
      pending.push(job);
      if (timer !== undefined) return;

      publish("");
      timer = schedule(() => {
        const batch = pending;
        pending = [];
        timer = undefined;
        publish(batch.length <= 3
          ? batch.map((j) => `${workerIdentity(j)}: ${jobStateLabel(j).toLowerCase()}.`).join(" ")
          : `${batch.length} workers: ${workerBatchSummary(batch)}. Open Worker history for details.`);
      }, delay);
    },
    dispose() {
      disposed = true;
      if (timer !== undefined) cancel(timer);
      timer = undefined;
      pending = [];
      seen.clear();
    },
  };
}
