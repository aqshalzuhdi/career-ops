import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { readJsonObject } from "@/lib/json-body";
import {
  addTimezone,
  deleteTimezone,
  getTimezoneSettings,
  TimezoneValidationError,
  updateTimezoneSettings,
} from "@/lib/timezone-settings-store";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "-";
}

function canRead(user: Parameters<typeof hasPermission>[0]): boolean {
  return hasPermission(user, "admin.settings.read") || hasPermission(user, "admin.settings.update");
}

function canWrite(user: Parameters<typeof hasPermission>[0]): boolean {
  return hasPermission(user, "admin.settings.update");
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    if (!user || !canRead(user)) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }
    const started = Date.now();
    try {
      const { settings, source } = await getTimezoneSettings();
      await appendTrafficLog({
        username: user.username,
        ip: resolveIp(req),
        category: "admin",
        method: "GET",
        path: "/api/admin/timezones",
        status: 200,
        durationMs: Date.now() - started,
        detail: `Loaded ${settings.timezones.length} timezones (default ${settings.defaultTimezone}, ${source})`,
      });
      return NextResponse.json({ success: true, ...settings, source });
    } catch (err) {
      await recordErrorLog({
        source: "admin-timezones",
        username: user.username,
        ip: resolveIp(req),
        method: "GET",
        path: "/api/admin/timezones",
        status: 500,
        error: err,
      });
      return NextResponse.json({ success: false, error: "Gagal memuat master timezone." }, { status: 500 });
    }
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    if (!user || !canWrite(user)) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }
    const started = Date.now();
    try {
      const body = await readJsonObject<Record<string, unknown>>(req);
      if (!body) return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
      const settings = await addTimezone(body);
      await appendTrafficLog({
        username: user.username,
        ip: resolveIp(req),
        category: "admin",
        method: "POST",
        path: "/api/admin/timezones",
        status: 201,
        durationMs: Date.now() - started,
        detail: `Added timezone: ${String(body.code || "")}`,
      });
      return NextResponse.json({ success: true, ...settings }, { status: 201 });
    } catch (err) {
      const status = err instanceof TimezoneValidationError ? 400 : 500;
      if (status === 500) {
        await recordErrorLog({
          source: "admin-timezones",
          username: user.username,
          ip: resolveIp(req),
          method: "POST",
          path: "/api/admin/timezones",
          status,
          error: err,
        });
      }
      return NextResponse.json(
        { success: false, error: err instanceof Error ? err.message : "Gagal menambah timezone." },
        { status },
      );
    }
  });
}

export async function PUT(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    if (!user || !canWrite(user)) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }
    const started = Date.now();
    try {
      const body = await readJsonObject<Record<string, unknown>>(req);
      if (!body) return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
      const settings = await updateTimezoneSettings(body);
      await appendTrafficLog({
        username: user.username,
        ip: resolveIp(req),
        category: "admin",
        method: "PUT",
        path: "/api/admin/timezones",
        status: 200,
        durationMs: Date.now() - started,
        detail: `Updated timezone settings (default ${settings.defaultTimezone})`,
      });
      return NextResponse.json({ success: true, ...settings });
    } catch (err) {
      const status = err instanceof TimezoneValidationError ? 400 : 500;
      if (status === 500) {
        await recordErrorLog({
          source: "admin-timezones",
          username: user.username,
          ip: resolveIp(req),
          method: "PUT",
          path: "/api/admin/timezones",
          status,
          error: err,
        });
      }
      return NextResponse.json(
        { success: false, error: err instanceof Error ? err.message : "Gagal memperbarui timezone." },
        { status },
      );
    }
  });
}

export async function DELETE(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    if (!user || !canWrite(user)) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }
    const started = Date.now();
    try {
      const code = req.nextUrl.searchParams.get("code")?.trim() || "";
      const settings = await deleteTimezone(code);
      await appendTrafficLog({
        username: user.username,
        ip: resolveIp(req),
        category: "admin",
        method: "DELETE",
        path: "/api/admin/timezones",
        status: 200,
        durationMs: Date.now() - started,
        detail: `Deleted timezone: ${code}`,
      });
      return NextResponse.json({ success: true, ...settings });
    } catch (err) {
      const status = err instanceof TimezoneValidationError ? 400 : 500;
      if (status === 500) {
        await recordErrorLog({
          source: "admin-timezones",
          username: user.username,
          ip: resolveIp(req),
          method: "DELETE",
          path: "/api/admin/timezones",
          status,
          error: err,
        });
      }
      return NextResponse.json(
        { success: false, error: err instanceof Error ? err.message : "Gagal menghapus timezone." },
        { status },
      );
    }
  });
}
