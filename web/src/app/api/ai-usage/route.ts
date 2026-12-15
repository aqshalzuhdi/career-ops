import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { careerOpsRoot, userChildEnv } from "@/lib/career-ops";
import { withApiAuth } from "@/lib/user-context";
import { fetchOpenRouterCredits, readUserAiUsageAsync } from "@/lib/ai-usage-ledger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    const usage = await readUserAiUsageAsync(careerOpsRoot(), user?.username);
    const env = userChildEnv(process.env);
    const openRouterCredits = await fetchOpenRouterCredits(env.OPENROUTER_API_KEY);
    return NextResponse.json({ usage, openRouterCredits });
  });
}
