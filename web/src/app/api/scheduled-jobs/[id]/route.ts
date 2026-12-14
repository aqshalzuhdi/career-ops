import type { NextRequest } from "next/server";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";
import { syncScheduledJobToMysql } from "@/lib/mysql-queue";
import { NextResponse } from "next/server";
import {
  deleteScheduledJob,
  patchScheduledJob,
  ScheduledJobValidationError,
} from "@/lib/scheduled-jobs";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

async function _PATCHImpl(req: Request, { params }: RouteContext) {
  const { id } = await params;
  try {
    const body = await req.json();
    const job = await patchScheduledJob(id, body);
    const activeUser = getActiveUserContext();
    if (job && activeUser) await syncScheduledJobToMysql(activeUser.username, job as unknown as Record<string, unknown>);
    return job
      ? NextResponse.json(job)
      : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (error) {
    const status = error instanceof ScheduledJobValidationError || error instanceof SyntaxError ? 400 : error instanceof Error && /lock timeout/i.test(error.message) ? 409 : 500;
    return NextResponse.json({ error: status === 500 ? "Could not update scheduled job." : error instanceof Error ? error.message : "Invalid update" }, { status });
  }
}

async function _DELETEImpl(_req: Request, { params }: RouteContext) {
  const { id } = await params;
  try {
    const job = await deleteScheduledJob(id);
    const activeUser = getActiveUserContext();
    if (job && activeUser) await syncScheduledJobToMysql(activeUser.username, job as unknown as Record<string, unknown>);
    return job ? NextResponse.json(job) : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (error) {
    const status = error instanceof Error && /lock timeout/i.test(error.message) ? 409 : 500;
    return NextResponse.json({ error: status === 409 ? "Scheduled jobs are busy; try again." : "Could not delete scheduled job." }, { status });
  }
}

export async function PATCH(req: NextRequest, context: any) {
  return withApiAuth(req, () => _PATCHImpl(req as any, context));
}

export async function DELETE(req: NextRequest, context: any) {
  return withApiAuth(req, () => _DELETEImpl(req as any, context));
}
