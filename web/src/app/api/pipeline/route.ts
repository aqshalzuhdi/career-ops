import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { pipelineSummary, withCloseDates } from "@/lib/career-ops";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _GETImpl() {
  const s = pipelineSummary();
  const applications = await withCloseDates(s.applications);
  return Response.json({
    inbox: s.inbox,
    applications,
    root: s.root,
    rootExists: s.rootExists,
  });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}
