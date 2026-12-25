import { NextRequest, NextResponse } from "next/server";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";
import { queryScanBreakdown } from "@/lib/scan-breakdown-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string; runId: string }> };

async function _GETImpl(req: NextRequest, { params }: RouteContext) {
  const activeUser = getActiveUserContext();
  if (!activeUser?.username) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id, runId } = await params;
  const sp = req.nextUrl.searchParams;
  const page = Number(sp.get("page") || "1");
  const pageSize = Number(sp.get("pageSize") || "25");
  const q = sp.get("q") || "";
  const status = sp.get("status") || "all";
  const portal = sp.get("portal") || "";

  const result = await queryScanBreakdown({
    username: activeUser.username,
    jobId: id,
    runId,
    page,
    pageSize,
    q,
    status,
    portal,
  });

  return NextResponse.json({ ok: true, jobId: id, runId, ...result });
}

export async function GET(req: NextRequest, ctx: RouteContext) {
  return withApiAuth(req, () => _GETImpl(req, ctx));
}
