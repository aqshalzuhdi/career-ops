import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { loadPromptGuideItems } from "@/lib/prompt-guide";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "setup.prompt_guide.read")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: setup.prompt_guide.read)." }, { status: 403 });
      }
      const { items, source } = await loadPromptGuideItems({ includeUnpublished: false });
      return NextResponse.json({ items, source });
    },
    "setup.prompt_guide.read",
  );
}
