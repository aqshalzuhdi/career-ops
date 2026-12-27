import { NextResponse, type NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import type { AuthenticatedUser } from "@/lib/auth-rbac";
import { readJsonObject } from "@/lib/json-body";
import { recordErrorLog } from "@/lib/error-logger";
import { getUserBackofficeConfig, saveUserBackofficeConfig } from "@/lib/portal-vault";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveOwnerUsername(req: NextRequest, user: AuthenticatedUser | null): string {
  if (user?.username) return user.username;
  return req.headers.get("x-career-ops-user")?.trim() || "default";
}

function resolveIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "-";
}

async function _GET(req: NextRequest, user: AuthenticatedUser | null) {
  const username = resolveOwnerUsername(req, user);
  try {
    const config = await getUserBackofficeConfig(username);
    return NextResponse.json({ config, deprecated: true, replacedBy: "co_webhook_profiles" });
  } catch (err) {
    await recordErrorLog({
      username,
      ip: resolveIp(req),
      source: "portal-backoffice-config",
      method: "GET",
      path: "/api/portals/vault/backoffice-config",
      status: 500,
      error: err,
    });
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to load backoffice config" }, { status: 500 });
  }
}

async function _PUT(_req: NextRequest, _user: AuthenticatedUser | null) {
  return NextResponse.json(
    {
      error: "External backoffice sync telah dipensiunkan dan disatukan ke Webhook Profiles (co_webhook_profiles).",
      deprecated: true,
      replacedBy: "co_webhook_profiles",
    },
    { status: 410 },
  );
}

async function _LEGACY_PUT_UNUSED(req: NextRequest, user: AuthenticatedUser | null) {
  const username = resolveOwnerUsername(req, user);
  const ip = resolveIp(req);
  try {
    const body = await readJsonObject(req);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const config = await saveUserBackofficeConfig(
      username,
      {
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : undefined,
        baseUrl: body.baseUrl !== undefined ? String(body.baseUrl) : undefined,
        checkEndpoint: body.checkEndpoint !== undefined ? String(body.checkEndpoint) : undefined,
        webhookUrl: body.webhookUrl !== undefined ? String(body.webhookUrl) : undefined,
        apiToken: body.apiToken !== undefined ? String(body.apiToken) : undefined,
        callbackToken: body.callbackToken !== undefined ? String(body.callbackToken) : undefined,
        minScoreThreshold: body.minScoreThreshold !== undefined ? Number(body.minScoreThreshold) : undefined,
      },
      ip,
    );
    return NextResponse.json({ config });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save backoffice config";
    const status = /invalid|provide|only https|blocked/i.test(message) ? 400 : 500;
    await recordErrorLog({
      username,
      ip,
      source: "portal-backoffice-config",
      method: "PUT",
      path: "/api/portals/vault/backoffice-config",
      status,
      error: err,
    });
    return NextResponse.json({ error: message }, { status });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, (user) => _GET(req, user));
}

export async function PUT(req: NextRequest) {
  return withApiAuth(req, (user) => _PUT(req, user));
}
void _LEGACY_PUT_UNUSED;
