import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog } from "@/lib/auth-rbac";
import { getSelfHealConfig, saveSelfHealConfig } from "@/lib/ai-self-heal";
import { getClientIpFromRequest, withApiAuth } from "@/lib/user-context";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async () => {
      const config = await getSelfHealConfig(true);
      return NextResponse.json({ config });
    },
    "admin.settings_self_heal.read",
  );
}

export async function PUT(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
      }
      const actor = user?.username || "admin";
      const config = await saveSelfHealConfig(body, actor);
      await appendTrafficLog({
        username: actor,
        category: "ADMIN",
        ip: getClientIpFromRequest(req),
        method: "PUT",
        path: "/api/admin/self-heal",
        status: 200,
        detail: `maxAttempts=${config.maxAttempts}, enabled=${config.enabled}`,
      }).catch(() => undefined);
      return NextResponse.json({ ok: true, config });
    },
    "admin.settings_self_heal.update",
  );
}
