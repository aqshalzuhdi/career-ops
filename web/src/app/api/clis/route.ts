import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import { careerOpsRoot } from "@/lib/career-ops";
import { detectClis } from "@/lib/clis";
import { readRememberedCli } from "@/lib/remembered-cli.mjs";
import { loadMasterConfig } from "@/lib/auth-rbac";

export const dynamic = "force-dynamic";

async function _GETImpl() {
  const master = await loadMasterConfig();
  const enableLocalAiEngine = master.enableLocalAiEngine !== false;
  const enableDirectAiApi = master.enableDirectAiApi !== false;
  return NextResponse.json({
    clis: enableLocalAiEngine ? detectClis() : [],
    remembered: enableLocalAiEngine ? readRememberedCli(careerOpsRoot()) : null,
    enableLocalAiEngine,
    enableDirectAiApi,
  });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}
