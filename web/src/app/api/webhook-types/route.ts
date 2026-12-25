import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordErrorLog } from "@/lib/error-logger";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";
import {
  createWebhookType,
  listWebhookTypes,
  WebhookTypeValidationError,
  type WebhookTypeGroup,
} from "@/lib/webhook-types-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function apiError(error: unknown, fallback: string) {
  if (error instanceof WebhookTypeValidationError || error instanceof SyntaxError) {
    return { status: 400, body: { error: error.message || fallback } };
  }
  return { status: 500, body: { error: fallback } };
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, async () => {
    try {
      const user = getActiveUserContext();
      if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const rawGroup = new URL(req.url).searchParams.get("group");
      const groupFilter: WebhookTypeGroup | undefined =
        rawGroup === "section" || rawGroup === "item" ? rawGroup : undefined;
      const types = await listWebhookTypes(user.username, groupFilter);
      return NextResponse.json({ types }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      void recordErrorLog({ source: "api-webhook-types", path: "/api/webhook-types", error });
      const failure = apiError(error, "Could not load webhook types.");
      return NextResponse.json(failure.body, { status: failure.status });
    }
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async () => {
    try {
      const user = getActiveUserContext();
      if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const body = (await req.json()) as Record<string, unknown>;
      const type = await createWebhookType(user.username, body);
      return NextResponse.json({ type }, { status: 201 });
    } catch (error) {
      void recordErrorLog({ source: "api-webhook-types", path: "/api/webhook-types", error });
      const failure = apiError(error, "Could not create webhook type.");
      return NextResponse.json(failure.body, { status: failure.status });
    }
  });
}
