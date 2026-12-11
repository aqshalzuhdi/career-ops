import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import path from "node:path";
import { careerOpsRoot } from "@/lib/career-ops";
import { atomicWrite } from "@/lib/core/safe-write";
import { readJsonObject } from "@/lib/json-body";
import { hasOversizedTask, MAX_TASK_TEXT, normalizeProgress } from "@/lib/prep.mjs";
import { readJsonFile } from "@/lib/json-file.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const file = () => path.join(careerOpsRoot(), "data", "prep-progress.json");

async function _GETImpl() {
  try {
    return Response.json(normalizeProgress(readJsonFile(file(), { ticks: {}, tasks: {} })));
  } catch {
    return Response.json(
      { error: "data/prep-progress.json could not be read. Fix or delete it, then reload." },
      { status: 500 },
    );
  }
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;

async function _PUTImpl(req: Request) {
  const body = await readJsonObject(req, { maxBytes: MAX_BODY_BYTES });
  if (!body) return Response.json({ error: "Expected a JSON object." }, { status: 400 });
  if (hasOversizedTask(body)) {
    return Response.json({ error: `A task is longer than ${MAX_TASK_TEXT} characters. Shorten it.` }, { status: 400 });
  }
  try {
    atomicWrite(file(), JSON.stringify(normalizeProgress(body), null, 2));
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "Could not write data/prep-progress.json." }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}

export async function PUT(req: NextRequest) {
  return withApiAuth(req, () => _PUTImpl(req as any));
}
