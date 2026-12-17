import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { careerOpsRoot, userChildEnv } from "@/lib/career-ops";
import { hasPermission } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import { fetchOpenRouterCredits, readUserAiUsageAsync } from "@/lib/ai-usage-ledger";
import { getUserProviderQuotas } from "@/lib/provider-quota";
import { resolveEffectiveProvidersAsync } from "@/lib/user-ai-models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    const wantRefresh = req.nextUrl.searchParams.get("refresh") === "1";
    const canRefresh = hasPermission(user, "setup.ai_usage.refresh");
    const forceRefresh = wantRefresh && canRefresh;
    const usage = await readUserAiUsageAsync(careerOpsRoot(), user?.username);
    const env = userChildEnv(process.env);
    const openRouterCredits = await fetchOpenRouterCredits(env.OPENROUTER_API_KEY);
    const providers = await resolveEffectiveProvidersAsync(user?.username || "local");
    const providerQuotas = await getUserProviderQuotas({
      username: user?.username,
      providers,
      env,
      usageLedger: usage,
      forceRefresh,
    });
    return NextResponse.json({ usage, openRouterCredits, providerQuotas, canRefresh });
  });
}
