import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { getActiveJob, sanitizeActiveJobId } from "@/lib/active-jobs-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, (actor) => {
    const id = sanitizeActiveJobId(req.nextUrl.searchParams.get("id"));
    if (!id) {
      return NextResponse.json({ found: false, error: "Invalid job id" }, { status: 400 });
    }
    const job = getActiveJob(actor?.username || "local", id);
    if (!job) {
      return NextResponse.json({ found: false }, { status: 404 });
    }
    return NextResponse.json({ found: true, job });
  });
}
