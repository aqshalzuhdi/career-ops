import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import {
  ALLOWED_ENV_FILES,
  isAllowedEnvFile,
  readMaskedEnvEntries,
  restoreEnvBackup,
  saveEnvEntries,
} from "@/lib/server-control-env-manager";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_master.manage")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const fileParam = req.nextUrl.searchParams.get("file") || ".env.local";
    if (!isAllowedEnvFile(fileParam)) {
      return NextResponse.json({ error: "Unsupported env file." }, { status: 400 });
    }
    return NextResponse.json({
      files: ALLOWED_ENV_FILES,
      ...readMaskedEnvEntries(fileParam),
    });
  });
}

export async function PUT(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_master.manage")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const body = (await req.json().catch(() => ({}))) as {
        file?: string;
        updates?: Record<string, string | null>;
      };
      const fileKey = String(body.file || "");
      if (!isAllowedEnvFile(fileKey)) {
        return NextResponse.json({ error: "Unsupported env file." }, { status: 400 });
      }
      if (!body.updates || typeof body.updates !== "object") {
        return NextResponse.json({ error: "updates object is required." }, { status: 400 });
      }
      const res = saveEnvEntries(fileKey, body.updates);
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "PUT",
        path: "/api/admin/server-control/env",
        status: 200,
        detail: `env_save file=${res.file} keys=${res.updatedKeys.join(",")} backup=${res.backupName || "none"}`,
      });
      return NextResponse.json({ ok: true, ...res, ...readMaskedEnvEntries(fileKey) });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-env",
        method: "PUT",
        path: "/api/admin/server-control/env",
        status: 400,
        error: err,
      });
      return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to save env file." }, { status: 400 });
    }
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
        action?: string;
        file?: string;
        backupName?: string;
      };
      const fileKey = String(body.file || "");
      if (body.action !== "restore" || !isAllowedEnvFile(fileKey) || !body.backupName) {
        return NextResponse.json({ error: "Invalid restore request." }, { status: 400 });
      }
      const res = restoreEnvBackup(fileKey, body.backupName);
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "POST",
        path: "/api/admin/server-control/env",
        status: 200,
        detail: `env_restore file=${fileKey} backup=${res.restored}`,
      });
      return NextResponse.json({ ok: true, ...res, ...readMaskedEnvEntries(fileKey) });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-env",
        method: "POST",
        path: "/api/admin/server-control/env",
        status: 400,
        error: err,
      });
      return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to restore env backup." }, { status: 400 });
    }
  });
}
