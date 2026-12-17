import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { clearCoreUpdateHistoryU3File, deleteCoreUpdateHistoryEntry } from "@/lib/core-update";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "admin.core_update.delete")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: admin.core_update.delete)." }, { status: 403 });
      }
      const { id } = await context.params;
      const mode = req.nextUrl.searchParams.get("mode") || "all";

      try {
        if (mode === "u3_only") {
          const result = await clearCoreUpdateHistoryU3File(id);
          if (!result.found) {
            return NextResponse.json({ error: "Riwayat patch tidak ditemukan." }, { status: 404 });
          }
          await appendTrafficLog({
            username: user.username,
            category: "ADMIN",
            method: "DELETE",
            path: `/api/admin/core-update/history/${id}?mode=u3_only`,
            status: 200,
            detail: `Delete U3 archive only for ${id} (u3Deleted=${result.u3Deleted})`,
          }).catch(() => {});
          return NextResponse.json({ ok: true, mode: "u3_only", id, u3Deleted: result.u3Deleted });
        }

        const result = await deleteCoreUpdateHistoryEntry(id);
        if (!result.found) {
          return NextResponse.json({ error: "Riwayat patch tidak ditemukan." }, { status: 404 });
        }
        await appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "DELETE",
          path: `/api/admin/core-update/history/${id}`,
          status: 200,
          detail: `Delete history & U3 archive for ${id} (u3Deleted=${result.u3Deleted})`,
        }).catch(() => {});
        return NextResponse.json({ ok: true, mode: "all", id, u3Deleted: result.u3Deleted });
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "Gagal menghapus arsip/riwayat patch." },
          { status: 500 },
        );
      }
    },
    "admin.core_update.delete",
  );
}
