import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import {
  listAlertHistory,
  readAlertsConfig,
  sendAlertNotification,
  toPublicAlertsConfig,
  writeAlertsConfig,
  type AlertThresholds,
} from "@/lib/server-control-alerts";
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
    return NextResponse.json({
      config: toPublicAlertsConfig(readAlertsConfig()),
      history: listAlertHistory(25),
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
        enabled?: boolean;
        telegramEnabled?: boolean;
        telegramBotToken?: string;
        clearTelegramBotToken?: boolean;
        telegramChatId?: string;
        discordEnabled?: boolean;
        discordWebhookUrl?: string;
        clearDiscordWebhookUrl?: boolean;
        webhookEnabled?: boolean;
        webhookUrl?: string;
        clearWebhookUrl?: boolean;
        thresholds?: Partial<AlertThresholds>;
      };
      const saved = writeAlertsConfig(body);
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "PUT",
        path: "/api/admin/server-control/alerts",
        status: 200,
        detail: `alerts_config_saved enabled=${saved.enabled} tg=${saved.telegramEnabled} discord=${saved.discordEnabled} webhook=${saved.webhookEnabled}`,
      });
      return NextResponse.json({ ok: true, config: toPublicAlertsConfig(saved) });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-alerts",
        method: "PUT",
        path: "/api/admin/server-control/alerts",
        status: 500,
        error: err,
      });
      return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to save alerts config." }, { status: 500 });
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
      const body = (await req.json().catch(() => ({}))) as { action?: string };
      if (body.action !== "test") {
        return NextResponse.json({ error: "Invalid action." }, { status: 400 });
      }
      const entry = await sendAlertNotification({
        severity: "info",
        eventKey: "manual_test",
        title: "Career-Ops Server Control Test Alert",
        message: `Triggered by ${user.username} from /admin/server-control.`,
        force: true,
      });
      void appendTrafficLog({
        username: user.username,
        category: "ADMIN",
        method: "POST",
        path: "/api/admin/server-control/alerts",
        status: entry.deliveredTo.length > 0 ? 200 : 502,
        detail: `alerts_test delivered=${entry.deliveredTo.join(",") || "none"} errors=${entry.errors.length}`,
      });
      return NextResponse.json({ ok: entry.deliveredTo.length > 0, entry });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-alerts",
        method: "POST",
        path: "/api/admin/server-control/alerts",
        status: 500,
        error: err,
      });
      return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to send test alert." }, { status: 500 });
    }
  });
}
