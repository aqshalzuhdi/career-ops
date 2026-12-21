import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { withApiAuth, getActiveUserContext } from "@/lib/user-context";
import { careerOpsRoot } from "@/lib/career-ops";
import { atomicWrite } from "@/lib/core/safe-write";
import { readJsonObject } from "@/lib/json-body";
import { pushUserTextFileToMysql, syncUserTextFilesWithMysql } from "@/lib/user-text-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REL_PATH = ".career-ops-web/client-state.json";
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_STORE_BYTES = 450 * 1024;
const MAX_KEY_COUNT = 80;
const MAX_VALUE_LEN = 32 * 1024;
const MAX_JOBS = 40;
const MAX_JOB_TEXT = 4000;

type ClientStateDoc = {
  v: 1;
  updatedAt: number;
  state: Record<string, string>;
  jobs: Record<string, unknown>[];
};

function isAllowedKey(key: string): boolean {
  if (typeof key !== "string" || !key || key.length > 160) return false;
  if (!key.startsWith("career-ops:")) return false;
  if (key === "career-ops:jobs") return false;
  return true;
}

function stateFilePath(): string {
  return path.join(careerOpsRoot(), REL_PATH);
}

function emptyDoc(): ClientStateDoc {
  return { v: 1, updatedAt: 0, state: {}, jobs: [] };
}

function sanitizeState(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_KEY_COUNT) break;
    if (!isAllowedKey(k) || typeof v !== "string" || v.length > MAX_VALUE_LEN) continue;
    out[k] = v;
    count++;
  }
  return out;
}

function compactJob(raw: unknown, maxText = MAX_JOB_TEXT): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== "string" || !obj.id.trim()) return null;
  const next: Record<string, unknown> = { ...obj };
  if (typeof next.text === "string" && next.text.length > maxText) {
    next.text = next.text.slice(-maxText);
  }
  if (Array.isArray(next.steps) && next.steps.length > 30) {
    next.steps = next.steps.slice(-30);
  }
  return next;
}

function jobTimestamp(job: Record<string, unknown>): number {
  const ended = typeof job.endedAt === "number" ? job.endedAt : 0;
  const started = typeof job.startedAt === "number" ? job.startedAt : 0;
  return Math.max(ended, started);
}

function mergeJobs(
  existing: Record<string, unknown>[],
  incoming: unknown[],
  replace: boolean,
): Record<string, unknown>[] {
  const map = new Map<string, Record<string, unknown>>();
  if (!replace) {
    for (const j of existing) {
      const c = compactJob(j);
      if (c) map.set(String(c.id), c);
    }
  }
  for (const raw of incoming) {
    const c = compactJob(raw);
    if (!c) continue;
    const id = String(c.id);
    const prev = map.get(id);
    if (!prev) {
      map.set(id, c);
      continue;
    }
    const prevTs = jobTimestamp(prev);
    const nextTs = jobTimestamp(c);
    const prevRunning = prev.status === "running";
    const nextRunning = c.status === "running";
    if (!nextRunning && prevRunning && nextTs < prevTs) continue;
    if (nextTs >= prevTs || (!prevRunning && nextRunning)) {
      map.set(id, c);
    }
  }
  return [...map.values()]
    .sort((a, b) => (Number(b.startedAt) || 0) - (Number(a.startedAt) || 0))
    .slice(0, MAX_JOBS);
}

function readDoc(): ClientStateDoc {
  const file = stateFilePath();
  if (!fs.existsSync(file)) return emptyDoc();
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return emptyDoc();
    return {
      v: 1,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
      state: sanitizeState(parsed.state),
      jobs: Array.isArray(parsed.jobs)
        ? (parsed.jobs.map((j: unknown) => compactJob(j)).filter(Boolean) as Record<string, unknown>[])
        : [],
    };
  } catch {
    return emptyDoc();
  }
}

function fitToLimit(doc: ClientStateDoc): string {
  let payload = JSON.stringify(doc);
  if (Buffer.byteLength(payload, "utf8") <= MAX_STORE_BYTES) return payload;
  const slim: ClientStateDoc = {
    ...doc,
    jobs: doc.jobs.map((j) => compactJob(j, 1200) ?? j),
  };
  payload = JSON.stringify(slim);
  if (Buffer.byteLength(payload, "utf8") <= MAX_STORE_BYTES) return payload;
  const slimmer: ClientStateDoc = {
    ...slim,
    jobs: slim.jobs.slice(0, 25).map((j) => compactJob(j, 300) ?? j),
  };
  return JSON.stringify(slimmer);
}

async function handleGet() {
  const user = getActiveUserContext();
  if (user?.username) {
    try {
      await syncUserTextFilesWithMysql(user.username, { force: false });
    } catch {
      // Fall back to local disk file when MySQL sync is temporarily unavailable.
    }
  }
  const doc = readDoc();
  return Response.json({ ok: true, ...doc });
}

async function handlePut(req: Request) {
  const body = await readJsonObject(req, { maxBytes: MAX_BODY_BYTES });
  if (!body) {
    return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  const user = getActiveUserContext();
  if (user?.username) {
    try {
      await syncUserTextFilesWithMysql(user.username, { force: false });
    } catch {
      // Continue with local state.
    }
  }
  const cur = readDoc();
  const nextState: Record<string, string> = { ...cur.state };
  if (body.state && typeof body.state === "object" && !Array.isArray(body.state)) {
    for (const [k, v] of Object.entries(body.state as Record<string, unknown>)) {
      if (!isAllowedKey(k)) continue;
      if (v === null) {
        delete nextState[k];
      } else if (typeof v === "string" && v.length <= MAX_VALUE_LEN) {
        nextState[k] = v;
      }
    }
  }
  const replaceJobs = body.replaceJobs === true;
  const nextJobs = Array.isArray(body.jobs)
    ? mergeJobs(cur.jobs, body.jobs, replaceJobs)
    : cur.jobs;

  const doc: ClientStateDoc = {
    v: 1,
    updatedAt: Date.now(),
    state: sanitizeState(nextState),
    jobs: nextJobs,
  };

  try {
    const file = stateFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    atomicWrite(file, fitToLimit(doc));
    if (user?.username) {
      await pushUserTextFileToMysql(user.username, REL_PATH).catch(() => {});
    }
    return Response.json({ ok: true, updatedAt: doc.updatedAt, jobs: doc.jobs });
  } catch {
    return Response.json({ error: "Could not save client state." }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => handleGet());
}

export async function PUT(req: NextRequest) {
  return withApiAuth(req, () => handlePut(req as unknown as Request));
}
