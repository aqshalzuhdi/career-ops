import fs from "node:fs";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { hasPermission, type AuthenticatedUser } from "@/lib/auth-rbac";
import { careerOpsRoot, portalsConfigPath } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { loadPortalsDocument, readPortalsState } from "@/lib/portals-config.mjs";
import { readJsonObject } from "@/lib/json-body";
import { recordErrorLog } from "@/lib/error-logger";
import {
  createPortalCredential,
  listPortalCredentials,
  listUserPortals,
  syncUserPortalsToMysql,
  type PortalAuthType,
  type PortalStrategy,
  type UserPortalPublic,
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

function readWatchedFromUserPortalsYml(): Array<{ name: string; careers_url: string; provider: string; enabled: boolean }> {
  try {
    const file = portalsConfigPath(careerOpsRoot());
    if (!fs.existsSync(file)) return [];
    const template = path.join(resolveCodeRoot(process.cwd(), process.env), "templates", "portals.example.yml");
    const { doc, seeded } = loadPortalsDocument(file, template);
    if (seeded) return [];
    const state = readPortalsState(doc);
    return state.companies.map((c) => ({
      name: c.name,
      careers_url: c.careers_url,
      provider: c.provider,
      enabled: c.enabled,
    }));
  } catch {
    return [];
  }
}

async function _GET(req: NextRequest, user: AuthenticatedUser | null) {
  const username = resolveOwnerUsername(req, user);
  try {
    const watched = readWatchedFromUserPortalsYml();
    let userPortals: UserPortalPublic[] = [];
    if (watched.length > 0) {
      userPortals = await syncUserPortalsToMysql(username, watched);
    } else {
      userPortals = await listUserPortals(username);
    }
    const portals = await listPortalCredentials(username);
    const permissions = {
      canRead: !user || hasPermission(user, "portals.vault.read"),
      canCreate: !user || hasPermission(user, "portals.vault.create"),
      canUpdate: !user || hasPermission(user, "portals.vault.update"),
      canDelete: !user || hasPermission(user, "portals.vault.delete"),
      canExecute: !user || hasPermission(user, "portals.vault.execute"),
    };
    return NextResponse.json({ portals, userPortals, permissions });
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
        userPortalId: String(body.userPortalId || ""),
        displayName: body.displayName ? String(body.displayName) : undefined,
        loginUrl: body.loginUrl ? String(body.loginUrl) : "",
        exploreUrl: body.exploreUrl ? String(body.exploreUrl) : undefined,
        authType: body.authType as PortalAuthType | undefined,
        loginUsername: body.loginUsername ? String(body.loginUsername) : "",
        loginPassword: body.loginPassword ? String(body.loginPassword) : "",
        strategy: body.strategy as PortalStrategy | undefined,
        titleKeywords: Array.isArray(body.titleKeywords) ? body.titleKeywords.map(String) : undefined,
        locationKeywords: Array.isArray(body.locationKeywords) ? body.locationKeywords.map(String) : undefined,
        enabled: body.enabled !== false,
        exploreIntervalMinutes: body.exploreIntervalMinutes !== undefined ? Number(body.exploreIntervalMinutes) : undefined,
      },
      ip,
    );
    return NextResponse.json({ portal: created }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to create portal credential";
    const status = /required|invalid|only https|blocked|not found|not owned/i.test(message) ? 400 : 500;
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
  return withApiAuth(req, (user) => {
    if (user && !hasPermission(user, "portals.vault.read")) {
      return NextResponse.json({ error: "Forbidden: missing portals.vault.read permission" }, { status: 403 });
    }
    return _GET(req, user);
  }, "portals.vault.read");
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => {
    if (user && !hasPermission(user, "portals.vault.create")) {
      return NextResponse.json({ error: "Forbidden: missing portals.vault.create permission" }, { status: 403 });
    }
    return _POST(req, user);
  }, "portals.vault.create");
}
