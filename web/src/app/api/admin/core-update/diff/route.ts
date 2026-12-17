import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { computeFileDiff } from "@/lib/core-update";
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
      const filePath = req.nextUrl.searchParams.get("path")?.trim() || "";
      if (!filePath) {
        return NextResponse.json({ error: "Parameter path wajib diisi." }, { status: 400 });
      }
      try {
        const result = await computeFileDiff(filePath);
        return NextResponse.json(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Gagal menghitung diff.";
        const status = msg.includes("blacklist") || msg.includes("tidak valid") ? 400 : 502;
        return NextResponse.json({ error: msg }, { status });
      }
    },
    "admin.core_update.read",
  );
}
