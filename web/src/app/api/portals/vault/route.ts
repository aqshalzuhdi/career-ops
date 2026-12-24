import { NextResponse, type NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import type { AuthenticatedUser } from "@/lib/auth-rbac";
import { readJsonObject } from "@/lib/json-body";
import { recordErrorLog } from "@/lib/error-logger";
import {
  createPortalCredential,
  listPortalCredentials,
  type PortalAuthType,
  type PortalStrategy,
} from "@/lib/portal-vault";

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
    const portals = await listPortalCredentials(username);
    return NextResponse.json({ portals });
  } catch (err) {
    await recordErrorLog({
      username,
      ip: resolveIp(req),
      source: "portal-vault-api",
      method: "GET",
      path: "/api/portals/vault",
      status: 500,
      error: err,
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to list portal credentials" },
      { status: 500 },
    );
  }
}

async function _POST(req: NextRequest, user: AuthenticatedUser | null) {
  const username = resolveOwnerUsername(req, user);
  const ip = resolveIp(req);
  try {
    const body = await readJsonObject(req);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const created = await createPortalCredential(
      username,
      {
        portalKey: String(body.portalKey || ""),
        displayName: String(body.displayName || ""),
        loginUrl: body.loginUrl ? String(body.loginUrl) : "",
        exploreUrl: String(body.exploreUrl || ""),
        authType: body.authType as PortalAuthType | undefined,
        loginUsername: body.loginUsername ? String(body.loginUsername) : "",
        loginPassword: body.loginPassword ? String(body.loginPassword) : "",
        strategy: body.strategy as PortalStrategy | undefined,
        titleKeywords: Array.isArray(body.titleKeywords) ? body.titleKeywords.map(String) : undefined,
        locationKeywords: Array.isArray(body.locationKeywords) ? body.locationKeywords.map(String) : undefined,
        enabled: body.enabled !== false,
      },
      ip,
    );
    return NextResponse.json({ portal: created }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create portal credential";
    const status = /required|invalid|only https|blocked/i.test(message) ? 400 : 500;
    await recordErrorLog({
      username,
      ip,
      source: "portal-vault-api",
      method: "POST",
      path: "/api/portals/vault",
      status,
      error: err,
    });
    return NextResponse.json({ error: message }, { status });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, (user) => _GET(req, user));
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POST(req, user));
}
