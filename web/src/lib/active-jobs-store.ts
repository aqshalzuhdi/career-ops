export type ActiveJobStep = { kind: "tool" | "status"; label: string; ts: number };
export type ActiveJobGate = { reason: string; message: string; confirmationRequired: boolean };

export type ActiveJobRecord = {
  id: string;
  owner: string;
  kind: string;
  input: string;
  status: "running" | "done" | "error" | "gated";
  steps: ActiveJobStep[];
  text: string;
  verdictLine: string;
  tokens: number;
  costUsd: number | null;
  reportN: number | null;
  gate?: ActiveJobGate;
  error?: string;
  startedAt: number;
  endedAt?: number;
  updatedAt: number;
};

const MAX_JOBS = 100;
const MAX_STEPS = 120;
const MAX_TEXT_CHARS = 8000;
const FINISHED_TTL_MS = 30 * 60 * 1000;
const SAFE_JOB_ID_RE = /^[a-z0-9_-]{1,80}$/i;

const globalStore = globalThis as typeof globalThis & {
  __careerOpsActiveJobs?: Map<string, ActiveJobRecord>;
};

function getMap(): Map<string, ActiveJobRecord> {
  if (!globalStore.__careerOpsActiveJobs) {
    globalStore.__careerOpsActiveJobs = new Map();
  }
  return globalStore.__careerOpsActiveJobs;
}

function keyFor(owner: string, id: string): string {
  return `${owner || "local"}:${id}`;
}

export function sanitizeActiveJobId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return SAFE_JOB_ID_RE.test(trimmed) ? trimmed : null;
}

function prune(map: Map<string, ActiveJobRecord>, now: number) {
  for (const [k, rec] of map) {
    if (rec.status !== "running" && now - (rec.endedAt ?? rec.updatedAt) > FINISHED_TTL_MS) {
      map.delete(k);
    }
  }
  if (map.size <= MAX_JOBS) return;
  const entries = [...map.entries()].sort((a, b) => a[1].updatedAt - b[1].updatedAt);
  for (const [k, rec] of entries) {
    if (map.size <= MAX_JOBS) break;
    if (rec.status !== "running") map.delete(k);
  }
}

export function startActiveJob(owner: string, id: string, meta: { kind: string; input: string }): ActiveJobRecord {
  const now = Date.now();
  const map = getMap();
  prune(map, now);
  const rec: ActiveJobRecord = {
    id,
    owner: owner || "local",
    kind: meta.kind,
    input: meta.input,
    status: "running",
    steps: [{ kind: "status", label: "Starting…", ts: now }],
    text: "",
    verdictLine: "",
    tokens: 0,
    costUsd: null,
    reportN: null,
    startedAt: now,
    updatedAt: now,
  };
  map.set(keyFor(rec.owner, id), rec);
  return rec;
}

export function recordActiveJobEvent(owner: string, id: string, event: unknown): void {
  if (!event || typeof event !== "object") return;
  const ev = event as Record<string, unknown>;
  const type = ev.type;
  if (type === "keepalive") return;
  const rec = getMap().get(keyFor(owner, id));
  if (!rec) return;
  const now = Date.now();
  rec.updatedAt = now;

  if (type === "tool" && typeof ev.name === "string") {
    rec.steps.push({ kind: "tool", label: ev.name, ts: now });
    if (rec.steps.length > MAX_STEPS) rec.steps = rec.steps.slice(-MAX_STEPS);
    return;
  }
  if (type === "status" && typeof ev.label === "string") {
    rec.steps.push({ kind: "status", label: ev.label, ts: now });
    if (rec.steps.length > MAX_STEPS) rec.steps = rec.steps.slice(-MAX_STEPS);
    return;
  }
  if (type === "text" && typeof ev.text === "string") {
    const full = rec.text + ev.text;
    const vm = full.match(/VERDICT:[^\n]*/i);
    if (vm) rec.verdictLine = vm[0];
    rec.text = full.slice(-MAX_TEXT_CHARS);
    return;
  }
  if (type === "done") {
    rec.status = "done";
    rec.tokens = typeof ev.tokens === "number" ? ev.tokens : rec.tokens;
    rec.costUsd = typeof ev.costUsd === "number" ? ev.costUsd : rec.costUsd;
    rec.reportN = typeof ev.reportN === "number" ? ev.reportN : rec.reportN;
    rec.endedAt = now;
    rec.steps.push({ kind: "status", label: "Done", ts: now });
    if (rec.steps.length > MAX_STEPS) rec.steps = rec.steps.slice(-MAX_STEPS);
    return;
  }
  if (type === "gated") {
    rec.status = "gated";
    rec.tokens = typeof ev.tokens === "number" ? ev.tokens : rec.tokens;
    rec.costUsd = typeof ev.costUsd === "number" ? ev.costUsd : rec.costUsd;
    if (typeof ev.reason === "string" && typeof ev.message === "string") {
      rec.gate = {
        reason: ev.reason,
        message: ev.message,
        confirmationRequired: ev.confirmationRequired === true,
      };
    }
    rec.endedAt = now;
    rec.steps.push({ kind: "status", label: "Evaluation stopped - review the reason", ts: now });
    if (rec.steps.length > MAX_STEPS) rec.steps = rec.steps.slice(-MAX_STEPS);
    return;
  }
  if (type === "error") {
    rec.status = "error";
    const msg = typeof ev.msg === "string" ? ev.msg : "Run failed";
    rec.error = msg;
    rec.endedAt = now;
    rec.steps.push({ kind: "status", label: msg, ts: now });
    if (rec.steps.length > MAX_STEPS) rec.steps = rec.steps.slice(-MAX_STEPS);
  }
}

export function finishActiveJobIfRunning(owner: string, id: string, fallbackError?: string): void {
  const rec = getMap().get(keyFor(owner, id));
  if (!rec || rec.status !== "running") return;
  const now = Date.now();
  rec.status = "error";
  rec.error = fallbackError || "Connection error";
  rec.endedAt = now;
  rec.updatedAt = now;
  rec.steps.push({ kind: "status", label: rec.error, ts: now });
  if (rec.steps.length > MAX_STEPS) rec.steps = rec.steps.slice(-MAX_STEPS);
}

export function getActiveJob(owner: string, id: string): ActiveJobRecord | null {
  const map = getMap();
  prune(map, Date.now());
  const rec = map.get(keyFor(owner, id));
  if (!rec) return null;
  return {
    ...rec,
    steps: [...rec.steps],
    gate: rec.gate ? { ...rec.gate } : undefined,
  };
}
