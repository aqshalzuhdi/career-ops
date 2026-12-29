import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import {
  backupMysqlTablesToLocalAndU3,
  getMysqlBackupStatus,
  restoreMysqlTablesToMysql,
  type BackupGroupFilter,
  type RestoreSource,
} from "@/lib/mysql-backup-sync";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseGroup(raw: unknown): BackupGroupFilter {
  if (raw === "a" || raw === "b" || raw === "all") return raw;
  return "all";
}

function parseSource(raw: unknown): RestoreSource {
  return raw === "local" ? "local" : "u3";
}

function parseTables(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw.map((item) => String(item || "").trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : undefined;
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!hasPermission(user, "admin.storage_telemetry.read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const group = parseGroup(req.nextUrl.searchParams.get("group"));
      const rawTables = req.nextUrl.searchParams.get("tables");
      const tables = rawTables
        ? rawTables.split(",").map((item) => item.trim()).filter(Boolean)
        : undefined;
      const status = await getMysqlBackupStatus({ group, tables });
      return NextResponse.json(status, { headers: { "Cache-Control": "no-store" } });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-mysql-backup",
        method: "GET",
        path: "/api/admin/mysql-backup",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not load MySQL backup status." },
        { status: 500 },
      );
    }
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!hasPermission(user, "admin.mysql_backup.sync")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const action = body.action === "restore" ? "restore" : body.action === "backup" ? "backup" : "";
      if (!action) {
        return NextResponse.json(
          { error: "Invalid action. Expected 'backup' or 'restore'." },
          { status: 400 },
        );
      }
      const group = parseGroup(body.group);
      const tables = parseTables(body.tables);
      const dryRun = body.dryRun === true;

      if (action === "backup") {
        const result = await backupMysqlTablesToLocalAndU3({
          group,
          tables,
          uploadToU3: body.uploadToU3 !== false,
          dryRun,
        });
        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/mysql-backup",
          status: 200,
          detail: `backup group=${group} dryRun=${dryRun} tables=${result.items.length}`,
        });
        return NextResponse.json({ action, group, dryRun, ...result });
      }

      const source = parseSource(body.source);
      const result = await restoreMysqlTablesToMysql({
        source,
        group,
        tables,
        overwrite: body.overwrite === true,
        onlyEmpty: body.onlyEmpty === true,
        dryRun,
      });
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "POST",
        path: "/api/admin/mysql-backup",
        status: 200,
        detail: `restore source=${source} group=${group} dryRun=${dryRun} tables=${result.items.length}`,
      });
      return NextResponse.json({ action, source, group, dryRun, ...result });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-mysql-backup",
        method: "POST",
        path: "/api/admin/mysql-backup",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Could not execute MySQL backup sync." },
        { status: 500 },
      );
    }
  });
}
