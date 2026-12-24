import { NextResponse, type NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { hasPermission, type AuthenticatedUser } from "@/lib/auth-rbac";
import { readJsonObject } from "@/lib/json-body";
import { recordErrorLog } from "@/lib/error-logger";
import {
  deletePortalCredential,
  getPortalCredentialById,
  updatePortalCredential,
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

async function _GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
  user: AuthenticatedUser | null,
) {
  const username = resolveOwnerUsername(req, user);
  const { id } = await context.params;
  try {
    const portal = await getPortalCredentialById(username, id);
    if (!portal) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ portal });
  } catch (err) {
    await recordErrorLog({
      username,
      ip: resolveIp(req),
      source: "portal-vault-api",
      method: "GET",
      path: `/api/portals/vault/${id}`,
      status: 500,
      error: err,
    });
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to load portal credential" }, { status: 500 });
  }
}

async function _PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
  user: AuthenticatedUser | null,
) {
  const username = resolveOwnerUsername(req, user);
  const ip = resolveIp(req);
  const { id } = await context.params;
  try {
    const body = await readJsonObject(req);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
    const updated = await updatePortalCredential(
      username,
      id,
      {
        displayName: body.displayName !== undefined ? String(body.displayName) : undefined,
        loginUrl: body.loginUrl !== undefined ? String(body.loginUrl) : undefined,
        exploreUrl: body.exploreUrl !== undefined ? String(body.exploreUrl) : undefined,
        authType: body.authType as PortalAuthType | undefined,
        loginUsername: body.loginUsername !== undefined ? String(body.loginUsername) : undefined,
        loginPassword: body.loginPassword !== undefined ? String(body.loginPassword) : undefined,
        strategy: body.strategy as PortalStrategy | undefined,
        titleKeywords: Array.isArray(body.titleKeywords) ? body.titleKeywords.map(String) : undefined,
        locationKeywords: Array.isArray(body.locationKeywords) ? body.locationKeywords.map(String) : undefined,
        enabled: body.enabled !== undefined ? Boolean(body.enabled) : undefined,
        exploreIntervalMinutes: body.exploreIntervalMinutes !== undefined ? Number(body.exploreIntervalMinutes) : undefined,
      },
      ip,
    );
    if (!updated) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ portal: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to update portal credential";
    const status = /invalid|only https|blocked|required/i.test(message) ? 400 : 500;
    await recordErrorLog({
      username,
      ip,
      source: "portal-vault-api",
      method: "PATCH",
      path: `/api/portals/vault/${id}`,
      status,
      error: err,
    });
    return NextResponse.json({ error: message }, { status });
  }
}

async function _DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
  user: AuthenticatedUser | null,
) {
  const username = resolveOwnerUsername(req, user);
  const ip = resolveIp(req);
  const { id } = await context.params;
  try {
    const deleted = await deletePortalCredential(username, id, ip);
    if (!deleted) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    await recordErrorLog({
      username,
      ip,
      source: "portal-vault-api",
      method: "DELETE",
      path: `/api/portals/vault/${id}`,
      status: 500,
      error: err,
    });
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to delete portal credential" }, { status: 500 });
  }
}

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApiAuth(req, (user) => {
    if (user && !hasPermission(user, "portals.vault.read")) {
      return NextResponse.json({ error: "Forbidden: missing portals.vault.read permission" }, { status: 403 });
    }
    return _GET(req, context, user);
  }, "portals.vault.read");
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApiAuth(req, (user) => {
    if (user && !hasPermission(user, "portals.vault.update")) {
      return NextResponse.json({ error: "Forbidden: missing portals.vault.update permission" }, { status: 403 });
    }
    return _PATCH(req, context, user);
  }, "portals.vault.update");
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApiAuth(req, (user) => {
    if (user && !hasPermission(user, "portals.vault.delete")) {
      return NextResponse.json({ error: "Forbidden: missing portals.vault.delete permission" }, { status: 403 });
    }
    return _DELETE(req, context, user);
  }, "portals.vault.delete");
}
