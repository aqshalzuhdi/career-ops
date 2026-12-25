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
    const startUrl = String(body.startUrl || "").trim();
    const portalId = body.portalId ? String(body.portalId).trim() : undefined;
    const engine = ["auto", "http", "playwright"].includes(String(body.engine || "auto"))
      ? String(body.engine || "auto")
      : "auto";

    if (!startUrl) {
      return NextResponse.json({ error: "startUrl is required." }, { status: 400 });
    }

    const codeRoot = resolveCodeRoot(process.cwd(), process.env);
    const modPath = path.join(codeRoot, "lib", "extraction", "url-analyzer.mjs");
    const mod = (await import(/* webpackIgnore: true */ pathToFileURL(modPath).href)) as {
      analyzePortalUrl: (params: {
        startUrl: string;
        portalId?: string;
        engine?: string;
      }) => Promise<Record<string, unknown>>;
    };
    const report = await mod.analyzePortalUrl({ startUrl, portalId, engine });

    appendTrafficLog({
      requestId,
      username,
      ip,
      durationMs: Date.now() - startedAt,
      category: "API",
      method: "POST",
      path: "/api/portals/analyze",
      status: 200,
      detail: `URL analysis ${String((report.page as { pageType?: string } | undefined)?.pageType || "unknown")}`,
    });

    return NextResponse.json(report);
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code) : "";
    const status = code === "SOURCE_URL_INVALID" ? 400 : 502;
    await recordErrorLog({
      requestId,
      username,
      ip,
      source: "portals-analyze",
      method: "POST",
      path: "/api/portals/analyze",
      status,
      error: err instanceof Error ? err : new Error(String(err)),
    });
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "URL analysis failed." },
      { status }
    );
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POST(req, user));
}
