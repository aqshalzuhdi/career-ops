import type { NextRequest } from "next/server";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";
import { syncScheduledJobToMysql } from "@/lib/mysql-queue";
import { NextResponse } from "next/server";
import {
  createScheduledJob,
  listScheduledJobsWithSot,
  parseScheduledJobInput,
  ScheduledJobValidationError,
  syncScheduledJobsSnapshotToU3,
} from "@/lib/scheduled-jobs";

function apiError(error: unknown, fallback: string) {
  if (error instanceof ScheduledJobValidationError || (error instanceof SyntaxError)) return { status: 400, body: { error: error.message || fallback } };
  if (error instanceof Error && /lock timeout/i.test(error.message)) return { status: 409, body: { error: "Scheduled jobs are busy; try again." } };
  return { status: 500, body: { error: fallback } };
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _GETImpl() {
  try {
    const activeUser = getActiveUserContext();
    const data = await listScheduledJobsWithSot(activeUser?.username || "");
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const failure = apiError(error, "Could not read scheduled jobs.");
    return NextResponse.json(failure.body, { status: failure.status });
  }
}

async function _POSTImpl(req: Request) {
  try {
    const fields = parseScheduledJobInput(await req.json());
    const job = await createScheduledJob(fields);
    const activeUser = getActiveUserContext();
    if (activeUser) {
      await syncScheduledJobsSnapshotToU3(activeUser.username);
      await syncScheduledJobToMysql(activeUser.username, job as unknown as Record<string, unknown>);
    }
    return NextResponse.json(job, { status: 201 });
  } catch (error) {
    const failure = apiError(error, "Could not create scheduled job.");
    return NextResponse.json(failure.body, { status: failure.status });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
