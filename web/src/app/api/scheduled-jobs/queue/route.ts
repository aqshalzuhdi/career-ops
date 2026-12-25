import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import { getScheduledJob } from "@/lib/scheduled-jobs";
import { isMysqlEnabled } from "@/lib/mysql-db";
import {
  deleteQueueJob,
  enqueueJobToMysql,
  listMysqlQueueAndRuns,
  retryFailedQueueJob,
} from "@/lib/mysql-queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    if (!isMysqlEnabled()) {
      return NextResponse.json({ enabled: false, queue: [], runs: [] });
    }
    const username = user?.username || "local";
    const canManageAll = !user || hasPermission(user, "admin.panel.read");
    const sp = req.nextUrl.searchParams;
    const data = await listMysqlQueueAndRuns(username, canManageAll, {
      qPage: Number(sp.get("qPage") || "1"),
      qPageSize: Number(sp.get("qPageSize") || "10"),
      qSearch: sp.get("qSearch") || "",
      qStatus: sp.get("qStatus") || "ALL",
      rPage: Number(sp.get("rPage") || "1"),
      rPageSize: Number(sp.get("rPageSize") || "10"),
      rSearch: sp.get("rSearch") || "",
      rStatus: sp.get("rStatus") || "ALL",
    });
    return NextResponse.json({ enabled: true, ...data }, { headers: { "Cache-Control": "no-store" } });
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    if (!isMysqlEnabled()) {
      return NextResponse.json({ error: "Background queue tidak aktif." }, { status: 400 });
    }
    let body: Record<string, unknown> = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "JSON tidak valid." }, { status: 400 });
    }
    const action = String(body.action || "");
    const username = user?.username || "local";
    const canManageAll = !user || hasPermission(user, "admin.panel.read");

    if (action === "enqueue") {
      const jobId = String(body.jobId || "");
      const job = getScheduledJob(jobId);
      if (!job) {
        return NextResponse.json({ error: "Scheduled job tidak ditemukan." }, { status: 404 });
      }
      const queueId = await enqueueJobToMysql(username, job as unknown as Record<string, unknown>);
      return NextResponse.json({ ok: true, queueId });
    }

    if (action === "retry") {
      const queueId = String(body.queueId || "");
      const ok = await retryFailedQueueJob(username, queueId, canManageAll);
      return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Queue item tidak ditemukan." }, { status: 404 });
    }

    if (action === "delete") {
      const queueId = String(body.queueId || "");
      const ok = await deleteQueueJob(username, queueId, canManageAll);
      return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Queue item tidak ditemukan." }, { status: 404 });
    }

    return NextResponse.json({ error: "Aksi tidak dikenal." }, { status: 400 });
  });
}
