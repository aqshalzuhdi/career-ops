import { withApiAuth } from "@/lib/user-context";
import { spawn } from "node:child_process";
import { NextRequest } from "next/server";
import { careerOpsRoot } from "@/lib/career-ops";
import { locateTailoredPdf } from "@/lib/cv-pdf-file";
import { revealCvRequest } from "@/lib/cv-reveal.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _POSTImpl(req: NextRequest) {
  const result = await revealCvRequest({
    searchParams: req.nextUrl.searchParams,
    locate: locateTailoredPdf,
    platform: process.platform,
    spawn,
    root: careerOpsRoot(),
    env: process.env,
  });
  if ("json" in result && result.json) {
    return Response.json(result.json, {
      status: result.status,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return new Response(("body" in result ? result.body : "") || null, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
