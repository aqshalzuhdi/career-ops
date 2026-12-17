import { NextResponse, type NextRequest } from "next/server";
import { userChildEnv } from "@/lib/career-ops";
import { testQuotaEndpoint } from "@/lib/provider-quota";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async () => {
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const url = String(body.url || "").trim();
      if (!url) {
        return NextResponse.json({ error: "URL endpoint quota wajib diisi." }, { status: 400 });
      }
      const env = userChildEnv(process.env);
      const envKey = String(body.envKey || "").trim();
      const inlineKey = String(body.apiKey || "").trim();
      const apiKey = inlineKey || (envKey ? String(env[envKey] || "").trim() : "");

      const result = await testQuotaEndpoint({
        url,
        method: body.method === "POST" ? "POST" : "GET",
        authHeader: typeof body.authHeader === "string" ? body.authHeader : "Authorization",
        authPrefix: typeof body.authPrefix === "string" ? body.authPrefix : "Bearer ",
        timeoutMs: typeof body.timeoutMs === "number" ? body.timeoutMs : 4000,
        apiKey,
      });
      return NextResponse.json(result, { status: result.ok ? 200 : result.status || 400 });
    },
    "setup.providers.test_quota",
  );
}
