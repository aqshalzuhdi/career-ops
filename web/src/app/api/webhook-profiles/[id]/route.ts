import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordErrorLog } from "@/lib/error-logger";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";
import {
  deleteWebhookProfile,
  getWebhookProfileRecord,
  saveWebhookProfile,
  WebhookProfileValidationError,
} from "@/lib/webhook-profiles-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function apiError(error: unknown, fallback: string) {
  if (error instanceof WebhookProfileValidationError || error instanceof SyntaxError) {
    return { status: /not found/i.test(error.message) ? 404 : 400, body: { error: error.message || fallback } };
  }
  return { status: 500, body: { error: fallback } };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApiAuth(req, async () => {
    try {
      const user = getActiveUserContext();
      if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const { id } = await context.params;
      const found = await getWebhookProfileRecord(user.username, id);
      if (!found) return NextResponse.json({ error: "Webhook profile not found." }, { status: 404 });
      const { callbackTokenEncrypted: _secret, ...pub } = found;
      return NextResponse.json({ profile: pub }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      void recordErrorLog({ source: "api-webhook-profiles-id", path: "/api/webhook-profiles/[id]", error });
      const failure = apiError(error, "Could not load webhook profile.");
      return NextResponse.json(failure.body, { status: failure.status });
    }
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApiAuth(req, async () => {
    try {
      const user = getActiveUserContext();
      if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const { id } = await context.params;
      const body = (await req.json()) as Record<string, unknown>;
      const result = await saveWebhookProfile(user.username, body, id);
      return NextResponse.json({ profile: result.profile });
    } catch (error) {
      void recordErrorLog({ source: "api-webhook-profiles-id", path: "/api/webhook-profiles/[id]", error });
      const failure = apiError(error, "Could not update webhook profile.");
      return NextResponse.json(failure.body, { status: failure.status });
    }
  });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApiAuth(req, async () => {
    try {
      const user = getActiveUserContext();
      if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const { id } = await context.params;
      await deleteWebhookProfile(user.username, id);
      return NextResponse.json({ ok: true });
    } catch (error) {
      void recordErrorLog({ source: "api-webhook-profiles-id", path: "/api/webhook-profiles/[id]", error });
      const failure = apiError(error, "Could not delete webhook profile.");
      return NextResponse.json(failure.body, { status: failure.status });
    }
  });
}
