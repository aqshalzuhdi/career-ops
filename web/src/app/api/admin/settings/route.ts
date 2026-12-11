import { NextResponse, type NextRequest } from "next/server";
import { loadMasterConfig, saveMasterConfig } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    () => {
      return NextResponse.json({ settings: loadMasterConfig() });
    },
    "admin_settings",
  );
}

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
      const current = loadMasterConfig();
      const next = {
        ...current,
        ...(typeof body.defaultProvider === "string" ? { defaultProvider: body.defaultProvider } : {}),
        ...(typeof body.defaultModel === "string" ? { defaultModel: body.defaultModel } : {}),
        ...(typeof body.allowCustomModel === "boolean" ? { allowCustomModel: body.allowCustomModel } : {}),
        ...(typeof body.maxAgentSteps === "number" ? { maxAgentSteps: Math.max(1, Math.min(64, body.maxAgentSteps)) } : {}),
        ...(typeof body.allowRegistration === "boolean" ? { allowRegistration: body.allowRegistration } : {}),
        ...(typeof body.defaultRole === "string" ? { defaultRole: body.defaultRole } : {}),
        ...(typeof body.systemPromptPrefix === "string" ? { systemPromptPrefix: body.systemPromptPrefix } : {}),
      };
      saveMasterConfig(next);
      return NextResponse.json({ ok: true, settings: next });
    },
    "admin_settings",
  );
}
