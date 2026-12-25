import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { NextResponse, type NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { appendTrafficLog, type AuthenticatedUser } from "@/lib/auth-rbac";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { readJsonObject } from "@/lib/json-body";
import { recordErrorLog } from "@/lib/error-logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveOwnerUsername(req: NextRequest, user: AuthenticatedUser | null): string {
  if (user?.username) return user.username;
  return req.headers.get("x-career-ops-user")?.trim() || "default";
}

function resolveIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "-";
}

async function _POST(req: NextRequest, user: AuthenticatedUser | null) {
  const startedAt = Date.now();
  const requestId = req.headers.get("x-request-id") || crypto.randomUUID();
  const username = resolveOwnerUsername(req, user);
  const ip = resolveIp(req);

  try {
    const body = (await readJsonObject<Record<string, unknown>>(req)) || {};
    const report = body.report && typeof body.report === "object" && !Array.isArray(body.report)
      ? (body.report as Record<string, unknown>)
      : null;

    if (!report) {
      return NextResponse.json({ error: "Analysis report is required." }, { status: 400 });
    }

    const codeRoot = resolveCodeRoot(process.cwd(), process.env);
    const modPath = path.join(codeRoot, "lib", "extraction", "schema-generator.mjs");
    const mod = (await import(/* webpackIgnore: true */ pathToFileURL(modPath).href)) as {
      generateSchemaDraft: (params: Record<string, unknown>) => Record<string, unknown>;
    };

    const draft = mod.generateSchemaDraft({
      report,
      navigationEdges: Array.isArray(body.navigationEdges) ? body.navigationEdges : [],
      selectedContainerSelector:
        typeof body.selectedContainerSelector === "string" ? body.selectedContainerSelector : undefined,
      selectedFieldKeys: Array.isArray(body.selectedFieldKeys) ? body.selectedFieldKeys : undefined,
      engine: typeof body.engine === "string" ? body.engine : "auto",
      limits: body.limits && typeof body.limits === "object" ? body.limits : undefined,
    });

    appendTrafficLog({
      requestId,
      username,
      ip,
      durationMs: Date.now() - startedAt,
      category: "API",
      method: "POST",
      path: "/api/portals/schema-draft",
      status: 200,
      detail: "Generated schema draft from URL analysis",
    });

    return NextResponse.json(draft);
  } catch (err) {
    await recordErrorLog({
      requestId,
      username,
      ip,
      source: "portals-schema-draft",
      method: "POST",
      path: "/api/portals/schema-draft",
      status: 500,
      error: err instanceof Error ? err : new Error(String(err)),
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate schema draft." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POST(req, user));
}
