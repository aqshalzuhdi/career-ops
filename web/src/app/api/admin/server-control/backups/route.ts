import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import {
  createMysqlBackupSnapshot,
  deleteDbBackupManifest,
  listDbBackupManifests,
  readDbBackupArchive,
  restoreMysqlBackupSnapshot,
} from "@/lib/server-control-backups";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_panel.read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const downloadId = req.nextUrl.searchParams.get("download");
    if (downloadId) {
      if (!hasPermission(user, "admin.server_master.manage")) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      try {
        const { manifest, buffer } = await readDbBackupArchive(downloadId);
        return new NextResponse(new Uint8Array(buffer), {
          status: 200,
          headers: {
            "Content-Type": "application/gzip",
            "Content-Disposition": `attachment; filename="${manifest.fileName}"`,
            "Cache-Control": "no-store",
          },
        });
      } catch (err) {
        return NextResponse.json({ error: err instanceof Error ? err.message : "Download failed." }, { status: 404 });
      }
    }
    return NextResponse.json({ backups: listDbBackupManifests() });
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_master.manage")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const body = (await req.json().catch(() => ({}))) as {
        action?: "create" | "restore" | "delete";
        backupId?: string;
        dryRun?: boolean;
      };
      if (body.action === "create") {
        const manifest = await createMysqlBackupSnapshot(user.username);
        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/backups",
          status: 200,
          detail: `backup_create id=${manifest.id} tables=${manifest.tableCount} rows=${manifest.totalRows} bytes=${manifest.sizeBytes}`,
        });
        return NextResponse.json({ ok: true, manifest, backups: listDbBackupManifests() });
      }
      if (body.action === "restore" && body.backupId) {
        const dryRun = body.dryRun !== false;
        const result = await restoreMysqlBackupSnapshot(body.backupId, dryRun);
        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/backups",
          status: 200,
          detail: `backup_restore id=${body.backupId} dryRun=${dryRun} tables=${result.tables.length}`,
        });
        return NextResponse.json({ ok: true, result });
      }
      if (body.action === "delete" && body.backupId) {
        const deleted = await deleteDbBackupManifest(body.backupId);
        return NextResponse.json({ ok: deleted, backups: listDbBackupManifests() });
      }
      return NextResponse.json({ error: "Invalid backup action." }, { status: 400 });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-backups",
        method: "POST",
        path: "/api/admin/server-control/backups",
        status: 500,
        error: err,
      });
      return NextResponse.json({ error: err instanceof Error ? err.message : "Backup operation failed." }, { status: 500 });
    }
  });
}
