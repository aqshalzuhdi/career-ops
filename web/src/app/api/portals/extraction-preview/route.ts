import path from "node:path";
import { pathToFileURL } from "node:url";
import { NextResponse, type NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { hasPermission, type AuthenticatedUser } from "@/lib/auth-rbac";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { readJsonObject } from "@/lib/json-body";
import { recordErrorLog } from "@/lib/error-logger";
import { appendTrafficLog } from "@/lib/auth-rbac";
import { resolveEffectiveTimezone } from "@/lib/timezone-settings-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveOwnerUsername(req: NextRequest, user: AuthenticatedUser | null): string {
  if (user?.username) return user.username;
  return req.headers.get("x-career-ops-user")?.trim() || "default";
}

function resolveIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "-";
}

async function loadExtractionRunner() {
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const runnerPath = path.join(codeRoot, "lib", "extraction", "extraction-runner.mjs");
  const mod = await import(/* webpackIgnore: true */ pathToFileURL(runnerPath).href);
  return mod as {
    runExtractionPreview: (params: Record<string, unknown>) => Promise<Record<string, unknown>>;
  };
}

async function _POST(req: NextRequest, user: AuthenticatedUser | null) {
  const username = resolveOwnerUsername(req, user);
  const ip = resolveIp(req);
  try {
    const body = await readJsonObject<Record<string, unknown>>(req);
    if (!body) {
      return NextResponse.json({ error: "Invalid JSON body", code: "INVALID_SCHEMA" }, { status: 400 });
    }
    const targetUrl = typeof body.targetUrl === "string" ? body.targetUrl.trim() : "";
    const defaultCompany = typeof body.companyName === "string" ? body.companyName.trim() : "";
    const extraction =
      body.extraction && typeof body.extraction === "object" && !Array.isArray(body.extraction)
        ? (body.extraction as Record<string, unknown>)
        : null;

    if (!targetUrl) {
      return NextResponse.json({ error: "targetUrl is required", code: "INVALID_URL" }, { status: 400 });
    }
    if (!extraction) {
      return NextResponse.json({ error: "extraction schema is required", code: "INVALID_SCHEMA" }, { status: 400 });
    }

    const { runExtractionPreview } = await loadExtractionRunner();
    const requestedTz = req.headers.get("x-user-timezone")?.trim() || (typeof body.timeZone === "string" ? body.timeZone.trim() : "");
    const timeZone = await resolveEffectiveTimezone(requestedTz);
    const traceId = req.headers.get("x-request-id")?.trim() || `tr_prev_${Date.now()}`;
    const result = await runExtractionPreview({
      targetUrl,
      extraction,
      defaultCompany,
      timeZone,
      correlation: { traceId, requestId: traceId, portalId: typeof body.portalId === "string" ? body.portalId : undefined },
      onTraffic: async (ev: Record<string, unknown>) => {
        await appendTrafficLog({
          requestId: String(ev.traceId || traceId),
          username,
          ip,
          category: "extraction",
          method: String(ev.method || "GET"),
          path: String(ev.path || targetUrl),
          status: Number(ev.status || 200),
          durationMs: Number(ev.durationMs || 0),
          detail: String(ev.detail || "Extraction preview"),
        });
      },
      onError: async (ev: Record<string, unknown>) => {
        await recordErrorLog({
          requestId: String(ev.traceId || traceId),
          username,
          ip,
          source: "portal-extraction",
          method: "POST",
          path: "/api/portals/extraction-preview",
          status: Number(ev.status || 500),
          error: new Error(`[${String(ev.errorCode || "EXTRACTION_ENGINE_FAILURE")}] ${String(ev.message || "")}`),
        });
      },
    } as Parameters<typeof runExtractionPreview>[0]);
    return NextResponse.json(result);
  } catch (err) {
    const code = (err as { code?: string })?.code || "EXTRACTION_FAILED";
    const message = err instanceof Error ? err.message : "Extraction preview failed";
    const status =
      code === "INVALID_URL" || code === "URL_NOT_ALLOWED" || code === "INVALID_SCHEMA" || code === "INVALID_SELECTOR"
        ? 400
        : code === "BOT_CHALLENGE_DETECTED"
          ? 422
          : code === "NAVIGATION_TIMEOUT"
            ? 504
            : 500;
    await recordErrorLog({
      username,
      ip,
      source: "portals-extraction-preview",
      method: "POST",
      path: "/api/portals/extraction-preview",
      status,
      error: err,
    });
    return NextResponse.json({ success: false, error: message, code }, { status });
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => {
    if (user && !hasPermission(user, "portals.vault.execute") && !hasPermission(user, "tab_intake")) {
      // Fall back to authenticated user if custom ACL not yet assigned
    }
    return _POST(req, user);
  });
}
