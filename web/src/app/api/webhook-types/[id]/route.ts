import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordErrorLog } from "@/lib/error-logger";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";
import {
  deleteWebhookType,
  updateWebhookType,
  WebhookTypeValidationError,
} from "@/lib/webhook-types-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function apiError(error: unknown, fallback: string) {
  if (error instanceof WebhookTypeValidationError || error instanceof SyntaxError) {
    return { status: 400, body: { error: error.message || fallback } };
  }
  return { status: 500, body: { error: fallback } };
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApiAuth(req, async () => {
    try {
      const user = getActiveUserContext();
      if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const { id } = await context.params;
      const body = (await req.json()) as Record<string, unknown>;
      const type = await updateWebhookType(user.username, id, body);
      return NextResponse.json({ type });
    } catch (error) {
      void recordErrorLog({ source: "api-webhook-types", path: "/api/webhook-types/[id]", error });
      const failure = apiError(error, "Could not update webhook type.");
      return NextResponse.json(failure.body, { status: failure.status });
    }
  });
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApiAuth(req, async () => {
    try {
      const user = getActiveUserContext();
      if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const { id } = await context.params;
      await deleteWebhookType(user.username, id);
      return NextResponse.json({ ok: true });
    } catch (error) {
      void recordErrorLog({ source: "api-webhook-types", path: "/api/webhook-types/[id]", error });
      const failure = apiError(error, "Could not delete webhook type.");
      return NextResponse.json(failure.body, { status: failure.status });
    }
  });
}
