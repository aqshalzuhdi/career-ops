

export function createJobsPersister({ write, isActive, delayMs = 1000, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let pending = null;
  let timer = null;

  const writePending = () => {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
    if (pending === null) return;
    const jobs = pending;
    pending = null;
    write(jobs);
  };

  return {
    
    save(jobs) {
      pending = jobs;
      if (!isActive(jobs)) {
        writePending();
        return;
      }
      if (timer === null) timer = setTimer(writePending, delayMs);
    },
    
    flush: writePending,
  };
}

export function restoreStoredJobs(stored, now) {
  if (!Array.isArray(stored)) return [];
  return stored.map((job) => {
    if (job?.status !== "running") return job;
    const steps = Array.isArray(job.steps) ? job.steps : [];
    return {
      ...job,
      status: "error",
      steps: [...steps, { kind: "status", label: "Interrupted (page reloaded)", ts: now }],
    };
  });
}

export function saveJobsAfterOpen(persister, ready, jobs) {
  if (!ready || !persister) return;
  persister.save(jobs);
}
