import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import { careerOpsRoot } from "@/lib/career-ops";
import { detectClis } from "@/lib/clis";
import { readRememberedCli } from "@/lib/remembered-cli.mjs";

export const dynamic = "force-dynamic";

async function _GETImpl() {
  return NextResponse.json({ clis: detectClis(), remembered: readRememberedCli(careerOpsRoot()) });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}
