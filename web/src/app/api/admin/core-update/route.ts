import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import {
  compareUpstreamWithLocal,
  loadCoreUpdateHistory,
  loadCoreUpdateRules,
  MAX_PATCH_FILES,
} from "@/lib/core-update";
import { isU3Enabled } from "@/lib/u3-storage";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "admin.core_update.read")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: admin.core_update.read)." }, { status: 403 });
      }
      const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
      try {
        const rules = await loadCoreUpdateRules();
        const [comparison, history] = await Promise.all([
          compareUpstreamWithLocal(forceRefresh, rules),
          loadCoreUpdateHistory(30),
        ]);
        return NextResponse.json({
          ...comparison,
          rules,
          maxPatchFiles: MAX_PATCH_FILES,
          history,
          canApply: hasPermission(user, "admin.core_update.apply"),
          canDelete: hasPermission(user, "admin.core_update.delete"),
          u3Enabled: isU3Enabled(),
        });
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "Gagal memeriksa pembaruan upstream core." },
          { status: 502 },
        );
      }
    },
    "admin.core_update.read",
  );
}
