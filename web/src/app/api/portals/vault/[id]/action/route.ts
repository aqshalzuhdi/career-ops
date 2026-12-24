import { NextResponse, type NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { hasPermission, type AuthenticatedUser } from "@/lib/auth-rbac";
import { readJsonObject } from "@/lib/json-body";
import { recordErrorLog } from "@/lib/error-logger";
import {
  importPortalStorageState,
  probePortalUrl,
  resetPortalCircuitBreaker,
  rollbackPortalSessionConfig,
  runPortalExploreCycle,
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

async function _POST(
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
    const action = String(body.action || "").trim();

    if (action === "import_storage_state") {
      const storageState = typeof body.storageState === "string" ? body.storageState : JSON.stringify(body.storageState || "");
      const portal = await importPortalStorageState(username, id, storageState, ip);
      return NextResponse.json({ ok: true, portal });
    }
    if (action === "rollback") {
      const portal = await rollbackPortalSessionConfig(username, id, ip);
      return NextResponse.json({ ok: true, portal });
    }
    if (action === "reset_circuit") {
      const portal = await resetPortalCircuitBreaker(username, id, ip);
      return NextResponse.json({ ok: true, portal });
    }
    if (action === "probe") {
      const result = await probePortalUrl(username, id, ip);
      return NextResponse.json(result, { status: 200 });
    }
    if (action === "analyze" || action === "explore") {
      const result = await runPortalExploreCycle(username, id, {
        mode: action,
        ip,
        forceBypassCooldown: Boolean(body.forceBypassCooldown),
      });
      return NextResponse.json(result, { status: result.ok ? 200 : 422 });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Action failed";
    const status = /not found/i.test(message) ? 404 : /invalid|json|no previous/i.test(message) ? 400 : 500;
    await recordErrorLog({
      username,
      ip,
      source: "portal-vault-action",
      method: "POST",
      path: `/api/portals/vault/${id}/action`,
      status,
      error: err,
    });
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withApiAuth(req, (user) => {
    if (user && !hasPermission(user, "portals.vault.execute")) {
      return NextResponse.json({ error: "Forbidden: missing portals.vault.execute permission" }, { status: 403 });
    }
    return _POST(req, context, user);
  }, "portals.vault.execute");
}
