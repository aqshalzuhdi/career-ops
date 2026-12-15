import { NextResponse, type NextRequest } from "next/server";
import { listUserApiTokens, readUserTrafficLogs } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      const limitParam = Number(req.nextUrl.searchParams.get("limit") || "500");
      const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 2000) : 500;
      const logs = await readUserTrafficLogs(user.username, limit);
      const tokens = (await listUserApiTokens(user.username)).map((t) => ({
        id: t.id,
        name: t.name,
        prefix: t.prefix,
      }));
      return NextResponse.json({ logs, tokens });
    },
    "api.my_logs.read",
  );
}
