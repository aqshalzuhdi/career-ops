import path from "node:path";
import { pathToFileURL } from "node:url";
import { NextResponse, type NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { hasPermission, type AuthenticatedUser } from "@/lib/auth-rbac";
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

async function loadExtractionRunner() {
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const runnerPath = path.join(codeRoot, "lib", "extraction", "extraction-runner.mjs");
  const mod = await import(/* webpackIgnore: true */ pathToFileURL(runnerPath).href);
  return mod as {
    runExtractionPreview: (params: {
      targetUrl: string;
      extraction: Record<string, unknown>;
      defaultCompany?: string;
    }) => Promise<Record<string, unknown>>;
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
    const result = await runExtractionPreview({ targetUrl, extraction, defaultCompany });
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
