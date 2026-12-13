import { NextResponse, type NextRequest } from "next/server";
import { loadMasterConfig } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => {
    const cfg = loadMasterConfig();
    const activeModels = cfg.aiModels.filter((m) => m.active);
    return NextResponse.json({
      defaultProvider: cfg.defaultProvider,
      defaultModel: cfg.defaultModel,
      allowCustomModel: cfg.allowCustomModel,
      models: activeModels,
    });
  });
}
