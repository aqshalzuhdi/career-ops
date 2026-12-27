import { NextResponse, type NextRequest } from "next/server";
import { getTimezoneSettings } from "@/lib/timezone-settings-store";
import { recordErrorLog } from "@/lib/error-logger";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    try {
      const { settings, source } = await getTimezoneSettings();
      return NextResponse.json({
        success: true,
        defaultTimezone: settings.defaultTimezone,
        timezones: settings.timezones.filter((t) => t.active),
        source,
      });
    } catch (err) {
      await recordErrorLog({
        source: "timezones-api",
        username: user?.username || "anonymous",
        method: "GET",
        path: "/api/timezones",
        status: 500,
        error: err,
      });
      return NextResponse.json({ success: false, error: "Gagal memuat daftar timezone." }, { status: 500 });
    }
  });
}
