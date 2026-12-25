import path from "node:path";
import { pathToFileURL } from "node:url";
import { NextResponse, type NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import type { AuthenticatedUser } from "@/lib/auth-rbac";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { readJsonObject } from "@/lib/json-body";
import { recordErrorLog } from "@/lib/error-logger";
import { appendTrafficLog } from "@/lib/auth-rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveOwnerUsername(req: NextRequest, user: AuthenticatedUser | null): string {
  if (user?.username) return user.username;
  return req.headers.get("x-career-ops-user")?.trim() || "default";
}

function resolveIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "-";
}

async function loadCallbackTransport() {
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const modPath = path.join(codeRoot, "lib", "webhooks", "callback-transport.mjs");
  const mod = await import(/* webpackIgnore: true */ pathToFileURL(modPath).href);
  return mod as {
    validateWebhookUrl: (raw: unknown) => string | null;
    redactCallbackUrl: (raw: string) => string;
    sendCallbackRequest: (params: {
      callbackUrl: string;
      payload: Record<string, unknown>;
      callbackToken?: string;
      eventId?: string;
      eventType?: string;
      timeoutMs?: number;
    }) => Promise<{ ok: boolean; status: number; preview: string; error?: string }>;
  };
}

async function _POST(req: NextRequest, user: AuthenticatedUser | null) {
  const username = resolveOwnerUsername(req, user);
  const ip = resolveIp(req);
  try {
    const body = await readJsonObject<Record<string, unknown>>(req);
    if (!body) {
      return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
    }

    const rawUrl = typeof body.callbackUrl === "string" ? body.callbackUrl.trim() : "";
    const callbackToken = typeof body.callbackToken === "string" ? body.callbackToken.trim() : undefined;

    const { validateWebhookUrl, redactCallbackUrl, sendCallbackRequest } = await loadCallbackTransport();
    const safeUrl = validateWebhookUrl(rawUrl);
    if (!safeUrl) {
      return NextResponse.json(
        { success: false, error: "Invalid or disallowed callback URL." },
        { status: 400 }
      );
    }

    const traceId = req.headers.get("x-request-id")?.trim() || `tr_wh_${Date.now()}`;
    const eventId = `scheduled-scan-test:${Date.now()}`;
    const result = await sendCallbackRequest({
      callbackUrl: safeUrl,
      callbackToken,
      eventId,
      eventType: "scheduled_scan.test",
      timeoutMs: 15_000,
      payload: {
        event: "scheduled_scan.test",
        eventId,
        generatedAt: new Date().toISOString(),
        message: "Career-Ops scheduled scan webhook test payload.",
      },
    });

    const redactedUrl = redactCallbackUrl(safeUrl);
    await appendTrafficLog({
      requestId: traceId,
      username,
      category: "webhook",
      method: "POST",
      path: redactedUrl,
      status: result.status,
      detail: result.ok
        ? "Scheduled scan webhook test delivered"
        : `Scheduled scan webhook test failed (HTTP ${result.status})`,
    }).catch(() => {});

    if (!result.ok) {
      await recordErrorLog({
        requestId: traceId,
        username,
        ip,
        source: "scheduled-scan-webhook-test",
        method: "POST",
        path: redactedUrl,
        status: result.status || 502,
        error: new Error(result.error || `Webhook test failed (HTTP ${result.status})`),
      });
      return NextResponse.json(
        {
          success: false,
          statusCode: result.status,
          error: result.error || `Webhook test failed (HTTP ${result.status})`,
        },
        { status: result.status >= 400 && result.status < 600 ? result.status : 502 }
      );
    }

    return NextResponse.json({
      success: true,
      statusCode: result.status,
      message: "Webhook test delivered successfully",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Webhook test failed";
    await recordErrorLog({
      username,
      ip,
      source: "scheduled-scan-webhook-test",
      method: "POST",
      path: "/api/scheduled-jobs/webhook-test",
      status: 500,
      error: err,
    });
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POST(req, user));
}
