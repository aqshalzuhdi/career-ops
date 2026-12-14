import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { resetUserWorkspace } from "@/lib/auth-rbac";
import { clearAllUserFilesFromU3 } from "@/lib/u3-storage";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    if (!user) {
      return Response.json({ error: "Reset workspace is only available in multi-user mode" }, { status: 400 });
    }
    const body = (await readJsonObject<{ includeEnv?: boolean }>(req)) ?? {};
    resetUserWorkspace(user.username, { includeEnv: Boolean(body.includeEnv) });
    await clearAllUserFilesFromU3(user.username);
    return Response.json({ ok: true });
  });
}
