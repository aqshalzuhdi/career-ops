import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { buildSelectivePatch } from "@/lib/core-update";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "admin.core_update.apply")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: admin.core_update.apply)." }, { status: 403 });
      }
      let body: Record<string, unknown> = {};
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const paths = Array.isArray(body.paths) ? body.paths.map(String) : [];
      try {
        const { filename, patchText, historyItem } = await buildSelectivePatch(paths, user.username);
        await appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/core-update/export",
          status: 200,
          detail: `Export ${filename} (${historyItem.stats.fileCount} files, +${historyItem.stats.additions}/-${historyItem.stats.deletions})`,
        }).catch(() => {});

        return new NextResponse(patchText, {
          status: 200,
          headers: {
            "Content-Type": "text/x-patch; charset=utf-8",
            "Content-Disposition": `attachment; filename="${filename}"`,
            "X-Patch-Filename": filename,
            "X-Patch-Files-Count": String(historyItem.stats.fileCount),
            "Cache-Control": "no-store",
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Gagal membuat file .patch.";
        const status =
          msg.includes("blacklist") || msg.includes("Maksimal") || msg.includes("Pilih minimal") || msg.includes("tidak valid")
            ? 400
            : 502;
        return NextResponse.json({ error: msg }, { status });
      }
    },
    "admin.core_update.apply",
  );
}
