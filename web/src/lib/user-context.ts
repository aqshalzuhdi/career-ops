import { buildDeprecationHeaders, isEndpointSunsetPassed, isProtectedCoreEndpoint, loadAllApiEndpointSettings, matchEndpointSetting } from "@/lib/api-registry";
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import { recordErrorLog } from "@/lib/error-logger";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import {
  authenticateApiToken,
  authenticateCookie,
  hasPermission,
  isMultiUserEnabled,
  mapRouteToPermission,
  appendTrafficLog,
  type AuthenticatedUser,
} from "@/lib/auth-rbac";

const globalForAls = globalThis as typeof globalThis & {
  __coUserAls?: AsyncLocalStorage<AuthenticatedUser>;
};

const userAls = (globalForAls.__coUserAls ??= new AsyncLocalStorage<AuthenticatedUser>());

export function getActiveUserContext(): AuthenticatedUser | undefined {
  return userAls.getStore();
}

export function runWithUserContext<T>(user: AuthenticatedUser, fn: () => T): T {
  return userAls.run(user, fn);
}

export async function getServerUser(): Promise<AuthenticatedUser | null> {
  if (!isMultiUserEnabled()) return null;
  try {
    const cookieStore = await cookies();
    const sid = cookieStore.get("cops_sid")?.value;
    return await authenticateCookie(sid);
  } catch {
    return null;
  }
}

export async function runWithServerUser<T>(fn: () => Promise<T> | T): Promise<T> {
  if (!isMultiUserEnabled()) return fn();
  const user = await getServerUser();
  if (!user) return fn();
  return userAls.run(user, fn);
}

export function getClientIpFromRequest(req: NextRequest | Request): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "-";
}

function extractTokenFromHeaders(req: NextRequest | Request): string | null {
  const xApiToken = req.headers.get("x-api-token");
  if (xApiToken && xApiToken.trim()) return xApiToken.trim();
  const auth = req.headers.get("authorization") || "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m && m[1].trim() ? m[1].trim() : null;
}

function extractTokenFromQuery(url: URL): string | null {
  const q = url.searchParams.get("token") || url.searchParams.get("api_token") || url.searchParams.get("apiKey");
  return q && q.trim() ? q.trim() : null;
}

async function extractTokenFromBody(req: NextRequest | Request): Promise<string | null> {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  const ct = req.headers.get("content-type") || "";
  if (!ct.toLowerCase().includes("application/json")) return null;
  try {
    const cloned = req.clone();
    const body = await cloned.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    const raw = (body as Record<string, unknown>).token ?? (body as Record<string, unknown>).apiToken ?? (body as Record<string, unknown>).api_token;
    return typeof raw === "string" && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export async function withApiAuth(
  req: NextRequest | Request,
  handler: (user: AuthenticatedUser | null) => Promise<Response> | Response,
  explicitPermission?: string | null,
): Promise<Response> {
  const startedAt = Date.now();
  const requestId = `req_${crypto.randomBytes(6).toString("hex")}`;
  const url = new URL(req.url);
  const fullPath = url.pathname + url.search;
  const method = req.method.toUpperCase();
  const ip = "headers" in req ? getClientIpFromRequest(req) : "-";
  const userAgent = "headers" in req ? req.headers.get("user-agent") || "" : "";

  if (!isMultiUserEnabled()) {
    const res = await handler(null);
    appendTrafficLog({
      requestId,
      username: "local",
      ip,
      category: classifyActivityCategory(url.pathname),
      method,
      path: fullPath,
      status: res.status,
      durationMs: Date.now() - startedAt,
      userAgent,
      authType: "session",
      detail: `${method} ${url.pathname} (${res.status})`,
    });
    return res;
  }

  const nextReq = req as NextRequest;
  const sid =
    typeof nextReq.cookies?.get === "function"
      ? nextReq.cookies.get("cops_sid")?.value
      : parseCookieHeader(req.headers.get("cookie") || "").cops_sid;

  const headerOrQueryToken = extractTokenFromHeaders(req) || extractTokenFromQuery(url);
  const bodyToken = headerOrQueryToken ? null : await extractTokenFromBody(req);

  let user: AuthenticatedUser | null = null;
  let authType: "session" | "api_token" | "anonymous" = "anonymous";
  let tokenInfo: { id: string; name: string; prefix: string } | null = null;

  if (headerOrQueryToken) {
    const tokenAuth = await authenticateApiToken(headerOrQueryToken);
    if (tokenAuth) {
      user = tokenAuth.user;
      authType = "api_token";
      tokenInfo = tokenAuth.token;
    }
  } else {
    // Prefer valid session cookie before falling back to body.token so domain payloads with a `token` field do not shadow browser sessions.
    user = await authenticateCookie(sid);
    if (user) {
      authType = "session";
    } else if (bodyToken) {
      const tokenAuth = await authenticateApiToken(bodyToken);
      if (tokenAuth) {
        user = tokenAuth.user;
        authType = "api_token";
        tokenInfo = tokenAuth.token;
      }
    }
  }

  const perm = explicitPermission !== undefined ? explicitPermission : mapRouteToPermission(url.pathname, req.method);

  if (!user) {
    appendTrafficLog({
      requestId,
      username: "anonymous",
      ip,
      category: "AUTH",
      method,
      path: fullPath,
      status: 401,
      durationMs: Date.now() - startedAt,
      userAgent,
      authType: "anonymous",
      detail: "Sesi atau token API tidak valid",
    });
    return NextResponse.json({ error: "Sesi atau token API tidak valid." }, { status: 401 });
  }

  if (perm && !hasPermission(user, perm)) {
    appendTrafficLog({
      requestId,
      username: user.username,
      ip,
      category: "RBAC",
      method,
      path: fullPath,
      status: 403,
      durationMs: Date.now() - startedAt,
      userAgent,
      authType,
      tokenId: tokenInfo?.id,
      tokenName: tokenInfo?.name,
      detail: `Akses ditolak: butuh izin ${perm}`,
    });
    return NextResponse.json({ error: `Akses ditolak (butuh izin: ${perm}).` }, { status: 403 });
  }

  let registrySetting = null;
  if (!isProtectedCoreEndpoint(url.pathname)) {
    const settingsMap = await loadAllApiEndpointSettings().catch(() => new Map());
    registrySetting = matchEndpointSetting(method, url.pathname, settingsMap);
    if (registrySetting) {
      const sunsetPassed = isEndpointSunsetPassed(registrySetting);
      if (!registrySetting.enabled || sunsetPassed) {
        const depHeaders = buildDeprecationHeaders(registrySetting);
        return NextResponse.json(
          {
            error:
              registrySetting.deprecationMessage ||
              (sunsetPassed
                ? "Endpoint ini sudah melewati tanggal sunset dan tidak lagi tersedia."
                : "Endpoint ini telah dinonaktifkan oleh administrator."),
            code: sunsetPassed ? "endpoint_sunset" : "endpoint_disabled",
            ...(registrySetting.sunsetAt ? { sunsetAt: registrySetting.sunsetAt } : {}),
            ...(registrySetting.successorPath ? { successorPath: registrySetting.successorPath } : {}),
          },
          { status: 410, headers: depHeaders },
        );
      }
      if (authType === "api_token" && !registrySetting.allowTokenAccess) {
        return NextResponse.json(
          { error: "Endpoint ini tidak mengizinkan akses melalui API Token." },
          { status: 403 },
        );
      }
    }
  }

  try {
    const res = await userAls.run(user, () => handler(user));
    if (registrySetting && (registrySetting.deprecated || registrySetting.sunsetAt)) {
      const depHeaders = buildDeprecationHeaders(registrySetting);
      for (const [hk, hv] of Object.entries(depHeaders)) {
        if (!res.headers.has(hk)) res.headers.set(hk, hv);
      }
    }
    appendTrafficLog({
      requestId,
      username: user.username,
      ip,
      category: classifyActivityCategory(url.pathname),
      method,
      path: fullPath,
      status: res.status,
      durationMs: Date.now() - startedAt,
      userAgent,
      authType,
      tokenId: tokenInfo?.id,
      tokenName: tokenInfo?.name,
      detail: `${method} ${url.pathname} (${res.status})`,
    });
    if (res.status >= 500) {
      let errMsg = `HTTP ${res.status} on ${method} ${url.pathname}`;
      try {
        const clone = res.clone();
        const ct = clone.headers.get("content-type") || "";
        if (ct.includes("application/json")) {
          const data = (await clone.json()) as Record<string, unknown>;
          if (typeof data?.error === "string" && data.error) errMsg = data.error;
        }
      } catch {
      }
      void recordErrorLog({
        requestId,
        username: user.username,
        ip,
        source: "api",
        method,
        path: fullPath,
        status: res.status,
        error: new Error(errMsg),
        context: { authType, tokenId: tokenInfo?.id },
      });
    }
    return res;
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Internal Server Error";
    appendTrafficLog({
      requestId,
      username: user.username,
      ip,
      category: classifyActivityCategory(url.pathname),
      method,
      path: fullPath,
      status: 500,
      durationMs: Date.now() - startedAt,
      userAgent,
      authType,
      tokenId: tokenInfo?.id,
      tokenName: tokenInfo?.name,
      detail: `Error: ${errMsg}`,
    });
    void recordErrorLog({
      requestId,
      username: user.username,
      ip,
      source: "api",
      method,
      path: fullPath,
      status: 500,
      error: err,
      context: { authType, tokenId: tokenInfo?.id },
    });
    throw err;
  }
}

function parseCookieHeader(header: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function classifyActivityCategory(pathname: string): string {
  if (pathname.startsWith("/api/auth/")) return "AUTH";
  if (pathname.startsWith("/api/admin/")) return "ADMIN";
  if (pathname.startsWith("/api/tokens")) return "TOKEN";
  if (pathname.startsWith("/api/my-logs")) return "LOGS";
  if (pathname.startsWith("/api/v1/")) return "PUBLIC_API";
  if (pathname.startsWith("/api/docs") || pathname.startsWith("/api-docs")) return "DOCS";
  if (pathname.startsWith("/api/fm")) return "FILES";
  if (
    pathname.startsWith("/api/application-kit") ||
    pathname.startsWith("/api/workspace") ||
    pathname.startsWith("/api/personalization") ||
    pathname.startsWith("/api/profile") ||
    pathname.startsWith("/api/memory")
  ) return "WORKSPACE";
  if (
    pathname.startsWith("/api/pipeline") ||
    pathname.startsWith("/api/status") ||
    pathname.startsWith("/api/tracker") ||
    pathname.startsWith("/api/followups") ||
    pathname.startsWith("/api/apply") ||
    pathname.startsWith("/api/answers") ||
    pathname.startsWith("/api/company-history") ||
    pathname.startsWith("/api/patterns") ||
    pathname.startsWith("/api/role-change-radar") ||
    pathname.startsWith("/api/quiet-companies") ||
    pathname.startsWith("/api/report") ||
    pathname.startsWith("/api/inbox") ||
    pathname.startsWith("/api/jd")
  ) return "PIPELINE";
  if (
    pathname.startsWith("/api/cv") ||
    pathname.startsWith("/api/cover-pdf") ||
    pathname.startsWith("/api/templates") ||
    pathname.startsWith("/api/documents") ||
    pathname.startsWith("/api/output") ||
    pathname.startsWith("/api/pdf-ready") ||
    pathname.startsWith("/api/page-format") ||
    pathname.startsWith("/api/prep-progress") ||
    pathname.startsWith("/api/keyword-match")
  ) return "CV";
  if (
    pathname.startsWith("/api/portals") ||
    pathname.startsWith("/api/explore") ||
    pathname.startsWith("/api/scheduled-jobs") ||
    pathname.startsWith("/api/scheduler")
  ) return "SCAN";
  if (
    pathname.startsWith("/api/run") ||
    pathname.startsWith("/api/runs") ||
    pathname.startsWith("/api/assistant") ||
    pathname.startsWith("/api/models") ||
    pathname.startsWith("/api/providers") ||
    pathname.startsWith("/api/ai-usage") ||
    pathname.startsWith("/api/usage") ||
    pathname.startsWith("/api/setup")
  ) return "AI";
  return "API";
}
