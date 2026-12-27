import { NextResponse, type NextRequest } from "next/server";
import { listFallbackTokens } from "@/lib/extraction-fallback-tokens-store";
import { recordErrorLog } from "@/lib/error-logger";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    try {
      const category = req.nextUrl.searchParams.get("category")?.trim() || "extraction_default";
      const { items, source } = await listFallbackTokens({ activeOnly: true, category });
      return NextResponse.json({ success: true, items, source });
    } catch (err) {
      await recordErrorLog({
        source: "portals-fallback-tokens",
        username: user?.username || "anonymous",
        method: "GET",
        path: "/api/portals/extraction-fallback-tokens",
        status: 500,
        error: err,
      });
      return NextResponse.json({ success: false, error: "Gagal memuat daftar fallback token." }, { status: 500 });
    }
  });
}
