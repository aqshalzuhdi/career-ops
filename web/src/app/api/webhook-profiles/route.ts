import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordErrorLog } from "@/lib/error-logger";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";
import {
  listWebhookProfiles,
  saveWebhookProfile,
  WebhookProfileValidationError,
} from "@/lib/webhook-profiles-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function apiError(error: unknown, fallback: string) {
  if (error instanceof WebhookProfileValidationError || error instanceof SyntaxError) {
    return { status: 400, body: { error: error.message || fallback } };
  }
  return { status: 500, body: { error: fallback } };
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, async () => {
    try {
      const user = getActiveUserContext();
      if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const scope = new URL(req.url).searchParams.get("scope") || undefined;
      const data = await listWebhookProfiles(user.username, { scope });
      return NextResponse.json({ profiles: data.profiles }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      void recordErrorLog({ source: "api-webhook-profiles", path: "/api/webhook-profiles", error });
      const failure = apiError(error, "Could not load webhook profiles.");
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
      const result = await saveWebhookProfile(user.username, body);
      return NextResponse.json({ profile: result.profile }, { status: 201 });
    } catch (error) {
      void recordErrorLog({ source: "api-webhook-profiles", path: "/api/webhook-profiles", error });
      const failure = apiError(error, "Could not create webhook profile.");
      return NextResponse.json(failure.body, { status: failure.status });
    }
  });
}
