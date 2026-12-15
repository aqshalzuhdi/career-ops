import { NextResponse, type NextRequest } from "next/server";
import { listUserApiTokens, readUserTrafficLogs, readUserTrafficSummary } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      const sp = req.nextUrl.searchParams;
      const limitParam = Number(sp.get("limit") || "500");
      const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 2000) : 500;
      const filters = {
        source: sp.get("source") || undefined,
        tokenId: sp.get("tokenId") || undefined,
        category: sp.get("category") || undefined,
        method: sp.get("method") || undefined,
        q: sp.get("q") || undefined,
      };
      const [logs, summaryData, rawTokens] = await Promise.all([
        readUserTrafficLogs(user.username, limit, filters),
        readUserTrafficSummary(user.username),
        listUserApiTokens(user.username),
      ]);
      const tokens = rawTokens.map((t) => ({
        id: t.id,
        name: t.name,
        prefix: t.prefix,
      }));
      return NextResponse.json({
        logs,
        tokens,
        summary: {
          total: summaryData.total,
          session: summaryData.session,
          apiToken: summaryData.apiToken,
          callback: summaryData.callback,
        },
        categories: summaryData.categories,
      });
    },
    "api.my_logs.read",
  );
}
