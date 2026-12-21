"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { scoreTone } from "@/lib/format";
import { resolveCliId } from "@/lib/saved-cli";
import { readFeatureModelOverride } from "@/components/ai-model-picker";
import { readFeaturePipelineOverride } from "@/components/prompt-pipeline-picker";
import { createWorkerFeedback } from "@/lib/worker-feedback.mjs";
import { readJobStream } from "@/lib/job-stream.mjs";
import { isClearableJob } from "@/lib/job-gate.mjs";
import { createJobsPersister, INTERRUPTED_RELOAD_LABEL, restoreStoredJobs, saveJobsAfterOpen } from "@/lib/jobs-persist.mjs";
import type { EVALUATION_GATE_REASONS } from "@/lib/evaluation-gate.mjs";
import { createRunSlots, DEFAULT_MAX_PARALLEL_RUNS, MAX_PARALLEL_RUNS_KEY, parseMaxParallelRuns } from "@/lib/run-slots.mjs";

export type JobStep = { kind: "tool" | "status"; label: string; ts: number };
export type JobGate = { reason: (typeof EVALUATION_GATE_REASONS)[number]; message: string; confirmationRequired: boolean };
export type JobResult = { score: number | null; summary: string; tone: "good" | "warn" | "bad" | "muted" };

export type Job = {
  id: string;
  title: string;
  subtitle?: string;
  page?: string;
  input?: string;
  kind?: string;
  pipelineId?: string;
  cvSource?: "cv_md" | "tailored_cv" | "upload";
  evaluationSections?: string[];

  brief?: Record<string, string>;
  batchId?: string;
  status: "running" | "done" | "error" | "gated";
  interruptedByReload?: boolean;
  gate?: JobGate;
  reviewDismissed?: boolean;
  steps: JobStep[];
  text: string;
  result?: JobResult;
  cost?: { tokens: number; usd?: number };
  reportN?: number | null;
  startedAt: number;
  endedAt?: number;
};

type StartOpts = { reuseJobId?: string; title: string; subtitle?: string; kind: string; input: string; page?: string; pipelineId?: string; cvSource?: "cv_md" | "tailored_cv" | "upload"; batchId?: string; brief?: Record<string, string>; evaluationSections?: string[]; overrideGate?: boolean; extraInstruction?: string; aiProvider?: string; aiModel?: string };

type Ctx = {
  jobs: Job[];
  ready: boolean;
  startJob: (opts: StartOpts) => string | null;
  removeJob: (id: string) => void;
  dismissReview: (id: string) => void;
  dismissAllReviews: () => void;
  clearFinished: () => void;
};

const JobsContext = createContext<Ctx | null>(null);
export function useJobs() {
  const c = useContext(JobsContext);
  if (!c) throw new Error("useJobs must be used within <JobsProvider>");
  return c;
}

const JOBS_KEY = "career-ops:jobs";

function maxParallelRuns(): number {
  try {
    return parseMaxParallelRuns(localStorage.getItem(MAX_PARALLEL_RUNS_KEY));
  } catch {
    return DEFAULT_MAX_PARALLEL_RUNS;
  }
}

const runSlots = createRunSlots(maxParallelRuns);

function parseVerdict(text: string): JobResult {
  const m = text.match(/VERDICT:\s*([\d.]+)\s*\/\s*5\s*[-:|-]+\s*(.+)/i);
  if (m) {
    const score = parseFloat(m[1]);
    return { score, summary: m[2].trim().replace(/\s+/g, " ").slice(0, 90), tone: scoreTone(`${score}`) };
  }
  const s = text.match(/\b([0-5](?:\.\d)?)\s*\/\s*5\b/);
  if (s) {
    const score = parseFloat(s[1]);
    return { score, summary: "", tone: scoreTone(`${score}`) };
  }
  return { score: null, summary: "", tone: "muted" };
}

export function JobsProvider({ children }: { children: React.ReactNode }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [ready, setReady] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const feedback = useRef<ReturnType<typeof createWorkerFeedback> | null>(null);
  useEffect(() => {
    const owner = createWorkerFeedback(setAnnouncement);
    feedback.current = owner;
    return () => { owner.dispose(); feedback.current = null; };
  }, []);
  const seq = useRef(0);

  const removed = useRef(new Set<string>());
  const activeStreams = useRef(new Set<string>());

  const remoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextRemote = useRef(false);

  const pushJobsRemote = (list: Job[]) => {
    if (skipNextRemote.current) {
      skipNextRemote.current = false;
      return;
    }
    if (remoteTimer.current) clearTimeout(remoteTimer.current);
    remoteTimer.current = setTimeout(() => {
      remoteTimer.current = null;
      fetch("/api/client-state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobs: list.slice(0, 40), replaceJobs: false }),
      }).catch(() => {});
    }, 900);
  };

  useEffect(() => {
    let localArr: Job[] = [];
    try {
      const raw = localStorage.getItem(JOBS_KEY);
      const arr = raw ? JSON.parse(raw) : null;
      if (Array.isArray(arr)) {
        localArr = restoreStoredJobs(arr, Date.now(), { preserveRunning: true });
        setJobs(localArr);
      }
    } catch {
      
    }
    setReady(true);

    let cancelled = false;
    fetch("/api/client-state", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; jobs?: unknown[] } | null) => {
        if (cancelled || !data?.ok || !Array.isArray(data.jobs)) return;
        const remote = restoreStoredJobs(data.jobs, Date.now(), { preserveRunning: false });
        if (!remote.length && !localArr.length) return;
        const map = new Map<string, Job>();
        for (const j of remote) map.set(j.id, j);
        let needBackfill = false;
        for (const j of localArr) {
          const prev = map.get(j.id);
          if (!prev) {
            map.set(j.id, j);
            needBackfill = true;
            continue;
          }
          const prevTs = Math.max(prev.endedAt ?? 0, prev.startedAt ?? 0);
          const curTs = Math.max(j.endedAt ?? 0, j.startedAt ?? 0);
          if (j.status === "running" || curTs > prevTs) {
            map.set(j.id, j);
            needBackfill = true;
          }
        }
        const merged = [...map.values()]
          .sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))
          .slice(0, 40);
        if (!needBackfill) skipNextRemote.current = true;
        setJobs(merged);
        try {
          localStorage.setItem(JOBS_KEY, JSON.stringify(merged));
        } catch {
          
        }
        if (needBackfill) {
          fetch("/api/client-state", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jobs: merged, replaceJobs: false }),
          }).catch(() => {});
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (remoteTimer.current) {
        clearTimeout(remoteTimer.current);
        remoteTimer.current = null;
      }
    };
  }, []);

  const persister = useRef<ReturnType<typeof createJobsPersister<Job>> | null>(null);
  if (persister.current === null) {
    persister.current = createJobsPersister<Job>({
      write: (list) => {
        const sliced = list.slice(0, 40);
        try {
          localStorage.setItem(JOBS_KEY, JSON.stringify(sliced));
        } catch {
          
        }
        pushJobsRemote(sliced);
      },
      isActive: (list) => list.some((j) => j.status === "running"),
    });
  }
  useEffect(() => {
    const owner = persister.current;
    const flush = () => owner?.flush();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  useEffect(() => {
    saveJobsAfterOpen(persister.current, ready, jobs);
  }, [jobs, ready]);

  // Reconcile jobs that were running before a hard reload against the server-side tracker.
  const pollingTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const timers = pollingTimers.current;

    const markInterrupted = (id: string) => {
      timers.delete(id);
      setJobs((js) =>
        js.map((j) => {
          if (j.id !== id || j.status !== "running") return j;
          const steps = Array.isArray(j.steps) ? j.steps : [];
          return {
            ...j,
            status: "error",
            interruptedByReload: true,
            steps: [...steps, { kind: "status", label: INTERRUPTED_RELOAD_LABEL, ts: Date.now() }],
          };
        }),
      );
    };

    const pollJob = async (id: string) => {
      if (cancelled || activeStreams.current.has(id) || removed.current.has(id)) {
        timers.delete(id);
        return;
      }
      try {
        const res = await fetch(`/api/run/status?id=${encodeURIComponent(id)}`, { cache: "no-store" });
        if (cancelled) return;
        if (!res.ok) {
          markInterrupted(id);
          return;
        }
        const data = await res.json();
        if (!data?.found || !data.job) {
          markInterrupted(id);
          return;
        }
        const srv = data.job;
        setJobs((js) =>
          js.map((j) => {
            if (j.id !== id || j.status !== "running") return j;
            const status = srv.status as Job["status"];
            const text = typeof srv.text === "string" && srv.text.length >= j.text.length ? srv.text : j.text;
            const steps = Array.isArray(srv.steps) && srv.steps.length > 0 ? srv.steps : j.steps;
            const result = status === "done" ? parseVerdict(srv.verdictLine || text) : j.result;
            const cost = status !== "error" && (srv.tokens ?? 0) > 0 ? { tokens: srv.tokens, usd: srv.costUsd ?? undefined } : j.cost;
            return {
              ...j,
              status,
              text,
              steps,
              result,
              cost,
              gate: srv.gate ?? j.gate,
              reportN: typeof srv.reportN === "number" ? srv.reportN : j.reportN,
              endedAt: typeof srv.endedAt === "number" ? srv.endedAt : j.endedAt,
            };
          }),
        );
        if (srv.status === "running") {
          timers.set(id, setTimeout(() => { void pollJob(id); }, 1500));
        } else {
          timers.delete(id);
          if (srv.status === "done" && typeof window !== "undefined" && (srv.kind === "evaluate" || srv.kind === "pdf")) {
            window.dispatchEvent(new CustomEvent("co-job-done", { detail: { kind: srv.kind, input: srv.input } }));
          }
        }
      } catch {
        if (!cancelled) {
          timers.set(id, setTimeout(() => { void pollJob(id); }, 2500));
        }
      }
    };

    for (const j of jobs) {
      if (j.status === "running" && !activeStreams.current.has(j.id) && !timers.has(j.id)) {
        timers.set(j.id, setTimeout(() => { void pollJob(j.id); }, 100));
      }
    }

    return () => {
      cancelled = true;
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, [ready, jobs]);

  const patch = useCallback((id: string, fn: (j: Job) => Job) => {
    setJobs((js) => js.map((j) => (j.id === id ? fn(j) : j)));
  }, []);

  const startJob = useCallback(
    (opts: StartOpts): string | null => {
      const reusedId = typeof opts.reuseJobId === "string" && opts.reuseJobId.trim() ? opts.reuseJobId.trim() : null;
      const id = reusedId ?? `job-${Date.now()}-${seq.current++}`;
      activeStreams.current.add(id);
      const startLabel = reusedId ? "Continuing evaluation…" : "Starting…";
      const job: Job = {
        id,
        title: opts.title,
        subtitle: opts.subtitle,
        page: opts.page,
        input: opts.input,
        kind: opts.kind,
        pipelineId: opts.pipelineId,
        cvSource: opts.cvSource,
        evaluationSections: opts.evaluationSections ? [...opts.evaluationSections] : undefined,
        brief: opts.brief ? { ...opts.brief } : undefined,
        batchId: opts.batchId,
        status: "running",
        steps: [{ kind: "status", label: startLabel, ts: Date.now() }],
        text: "",
        startedAt: Date.now(),
      };
      setJobs((js) => {
        if (reusedId && js.some((j) => j.id === reusedId)) {
          return js.map((j) => (j.id === reusedId ? { ...job, pipelineId: opts.pipelineId ?? j.pipelineId, cvSource: opts.cvSource ?? j.cvSource } : j));
        }
        return [job, ...js];
      });

      const steps: JobStep[] = [];
      (async () => {

        const release = await runSlots.acquire(opts.kind, (position) => {
          const step: JobStep = { kind: "status", label: `Queued: ${position} waiting (at most ${maxParallelRuns()} at once)`, ts: Date.now() };
          steps.push(step);
          patch(id, (j) => ({ ...j, steps: [...j.steps, step] }));
        });

        if (removed.current.has(id)) {
          removed.current.delete(id);
          release();
          return;
        }
        try {

          const cliId = await resolveCliId((stale, replacement) => {
            const label = replacement
              ? `Saved CLI '${stale}' is not installed - using '${replacement}'`
              : `Saved CLI '${stale}' is not installed`;
            const step: JobStep = { kind: "status", label, ts: Date.now() };
            steps.push(step);
            patch(id, (j) => ({ ...j, steps: [...j.steps, step] }));
          });
          if (!cliId) {
            feedback.current?.push({ ...job, status: "error" });
            patch(id, (j) => ({
              ...j,
              status: "error",
              endedAt: Date.now(),
              steps: [...j.steps, { kind: "status", label: "No CLI configured - open Config and click Save config", ts: Date.now() }],
            }));
            return;
          }
          let text = "";
          let verdictLine = "";
          let doneTokens = 0;
          let doneCostUsd: number | null = null;
          let doneReportN: number | null = null;
          let finished = false;
          const finish = (status: "done" | "error" | "gated", lastLabel?: string, gate?: JobGate) => {
            if (finished) return;
            finished = true;
            feedback.current?.push({ ...job, status });
            const result = status === "done" ? parseVerdict(verdictLine || text) : undefined;
            const cost = status !== "error" && doneTokens > 0 ? { tokens: doneTokens, usd: doneCostUsd ?? undefined } : undefined;
            patch(id, (j) => ({
              ...j,
              status,
              gate,
              result,
              cost,
              reportN: doneReportN,
              endedAt: Date.now(),
              steps: lastLabel ? [...j.steps, { kind: "status", label: lastLabel, ts: Date.now() }] : j.steps,
            }));

            if (status === "done" || status === "gated") {
              fetch("/api/runs/save", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id, title: opts.title, subtitle: opts.subtitle, page: opts.page, input: opts.input, status, gate, result, cost, steps, output: text }),
              }).catch(() => {});

              if (status === "done" && typeof window !== "undefined" && (opts.kind === "evaluate" || opts.kind === "pdf")) {
                window.dispatchEvent(new CustomEvent("co-job-done", { detail: { kind: opts.kind, input: opts.input } }));
              }
            }
          };

          try {
            const res = await fetch("/api/run", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ jobId: id, ...(opts.pipelineId ? { pipelineId: opts.pipelineId } : {}), ...(opts.cvSource ? { cvSource: opts.cvSource } : {}), kind: opts.kind, input: opts.input, cliId, brief: opts.brief, evaluationSections: opts.evaluationSections, overrideGate: opts.overrideGate === true ? true : undefined, ...(opts.extraInstruction ? { extraInstruction: opts.extraInstruction } : {}), ...readFeatureModelOverride("evaluate"), ...readFeaturePipelineOverride(opts.kind === "pdf" ? "tailored_cv" : "job_evaluate"), ...(opts.aiProvider ? { aiProvider: opts.aiProvider } : {}), ...(opts.aiModel ? { aiModel: opts.aiModel } : {}) }),
            });
            if (!res.ok || !res.body) {
              const e = await res.json().catch(() => ({}));
              finish("error", e.error || "Failed to start");
              return;
            }
            const completion = await readJobStream(res.body, (ev) => {
              if (ev.type === "tool") {
                steps.push({ kind: "tool", label: ev.name, ts: Date.now() });
                patch(id, (j) => ({ ...j, steps: [...j.steps, { kind: "tool", label: ev.name, ts: Date.now() }] }));
              } else if (ev.type === "status") {
                steps.push({ kind: "status", label: ev.label, ts: Date.now() });
                patch(id, (j) => ({ ...j, steps: [...j.steps, { kind: "status", label: ev.label, ts: Date.now() }] }));
              } else if (ev.type === "text") {
                const full = text + ev.text;
                const vm = full.match(/VERDICT:[^\n]*/i);
                if (vm) verdictLine = vm[0];
                text = full.slice(-8000);
                patch(id, (j) => ({ ...j, text }));
              }
            });
            if (completion.status === "error") {
              finish("error", completion.message);
              return;
            }
            doneTokens = completion.tokens ?? 0;
            doneCostUsd = completion.costUsd ?? null;
            if (completion.status === "gated") {
              finish("gated", "Evaluation stopped - review the reason", {
                reason: completion.reason,
                message: completion.message,
                confirmationRequired: completion.confirmationRequired,
              });
              return;
            }
            doneReportN = typeof completion.reportN === "number" ? completion.reportN : null;
            finish("done", "Done");
          } catch {
            finish("error", "Connection error");
          }
        } finally {
          activeStreams.current.delete(id);
          release();
        }
      })();

      return id;
    },
    [patch],
  );

  const removeJob = useCallback((id: string) => {
    removed.current.add(id);
    setJobs((js) => js.filter((j) => j.id !== id));
  }, []);
  const dismissReview = useCallback((id: string) => {
    setJobs((js) => js.map((j) => (j.id === id ? { ...j, reviewDismissed: true } : j)));
  }, []);
  const dismissAllReviews = useCallback(() => {
    setJobs((js) =>
      js.map((j) =>
        j.kind === "evaluate" && !j.reviewDismissed && (j.status === "gated" || Boolean(j.gate))
          ? { ...j, reviewDismissed: true }
          : j,
      ),
    );
  }, []);
  const clearFinished = useCallback(() => setJobs((js) => js.filter((j) => !isClearableJob(j))), []);

  const value = useMemo(
    () => ({ jobs, ready, startJob, removeJob, dismissReview, dismissAllReviews, clearFinished }),
    [jobs, ready, startJob, removeJob, dismissReview, dismissAllReviews, clearFinished],
  );

  return (
    <JobsContext.Provider value={value}>
      {children}
      <div role="status" aria-label="Worker task status" aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</div>
    </JobsContext.Provider>
  );
}
