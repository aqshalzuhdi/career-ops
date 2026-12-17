import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { getCoreUpdateHistoryById } from "@/lib/core-update";
import { downloadCorePatchFromU3, isU3Enabled } from "@/lib/u3-storage";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "admin.core_update.read")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: admin.core_update.read)." }, { status: 403 });
      }
      if (!isU3Enabled()) {
        return NextResponse.json({ error: "Storage U3 sedang tidak aktif." }, { status: 503 });
      }
      const { id } = await context.params;
      const entry = await getCoreUpdateHistoryById(id);
      if (!entry) {
        return NextResponse.json({ error: "Riwayat patch tidak ditemukan." }, { status: 404 });
      }
      if (!entry.u3Key) {
        return NextResponse.json({ error: "File arsip .patch tidak tersedia di U3 (mungkin sudah dihapus atau U3 nonaktif saat export)." }, { status: 404 });
      }
      const content = await downloadCorePatchFromU3(entry.u3Key);
      if (content === null) {
        return NextResponse.json({ error: "File arsip .patch tidak ditemukan di bucket U3." }, { status: 404 });
      }
      return new NextResponse(content, {
        status: 200,
        headers: {
          "Content-Type": "text/x-patch; charset=utf-8",
          "Content-Disposition": `attachment; filename="${entry.patchFilename}"`,
          "X-Patch-Filename": entry.patchFilename,
          "Cache-Control": "no-store",
        },
      });
    },
    "admin.core_update.read",
  );
}
