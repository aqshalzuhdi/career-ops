import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  checkRequest,
  parseAllowedHosts,
  parseAllowedOrigins,
} from "@/lib/origin-guard.mjs";
import { careerOpsRoot } from "@/lib/career-ops";
import { dataRootGate, refusalPage } from "@/lib/data-root-gate.mjs";
import {
  appendTrafficLog,
  authenticateApiToken,
  authenticateCookie,
  hasPermission,
  isMultiUserEnabled,
  mapRouteToPermission,
} from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { getClientIpFromRequest } from "@/lib/user-context";

export async function proxy(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  const fullPath = pathname + req.nextUrl.search;
  const method = req.method.toUpperCase();
  const ip = getClientIpFromRequest(req);
  const userAgent = req.headers.get("user-agent") || "";
  const isApi = pathname === "/api" || pathname.startsWith("/api/");

  const decision = checkRequest({
    secFetchSite: req.headers.get("sec-fetch-site"),
    origin: req.headers.get("origin"),
    host: req.headers.get("x-forwarded-host") || req.headers.get("host"),
    allowedHosts: parseAllowedHosts(process.env.CAREER_OPS_WEB_ALLOWED_HOSTS),
    allowedOrigins: parseAllowedOrigins(process.env.CAREER_OPS_ALLOWED_ORIGINS),
  });
  if (!decision.ok) {
    appendTrafficLog({
      username: "anonymous",
      ip,
      category: "SECURITY",
      method,
      path: fullPath,
      status: decision.status,
      userAgent,
      authType: "anonymous",
      detail: `Origin guard: ${decision.reason}`,
    });
    return NextResponse.json({ error: decision.reason }, { status: decision.status });
  }

  let currentUsername = "local";

  if (isMultiUserEnabled()) {
    const isHealthOrVersion = pathname === "/api/version" || pathname === "/api/health";
    const isPublic =
      pathname === "/login" ||
      pathname.startsWith("/api/auth/") ||
      isHealthOrVersion;

    const sid = req.cookies.get("cops_sid")?.value;
    let user = null;
    if (!isHealthOrVersion && sid) {
      try {
        user = await authenticateCookie(sid);
      } catch (err) {
        void recordErrorLog({
          username: "anonymous",
          ip,
          source: "proxy-auth-cookie",
          method,
          path: fullPath,
          status: 500,
          error: err instanceof Error ? err : new Error(String(err)),
        });
      }
    }
    let authType: "session" | "api_token" | "anonymous" = user ? "session" : "anonymous";
    let tokenInfo: { id: string; name: string } | null = null;

    if (!isPublic) {
      if (!user && isApi) {
        const authHeader = req.headers.get("authorization") || "";
        const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
        const hToken = req.headers.get("x-api-token")?.trim() || (bearerMatch && bearerMatch[1].trim()) || "";
        const qToken =
          hToken ||
          req.nextUrl.searchParams.get("token") ||
          req.nextUrl.searchParams.get("api_token") ||
          req.nextUrl.searchParams.get("apiKey");
        if (qToken) {
          try {
            const tokenAuth = await authenticateApiToken(qToken);
            if (tokenAuth) {
              user = tokenAuth.user;
              authType = "api_token";
              tokenInfo = tokenAuth.token;
            }
          } catch (err) {
            void recordErrorLog({
              username: "anonymous",
              ip,
              source: "proxy-auth-token",
              method,
              path: fullPath,
              status: 500,
              error: err instanceof Error ? err : new Error(String(err)),
            });
          }
        } else {
          const ct = req.headers.get("content-type") || "";
          const mayCarryBodyToken =
            method !== "GET" &&
            method !== "HEAD" &&
            method !== "OPTIONS" &&
            ct.toLowerCase().includes("application/json");
          if (mayCarryBodyToken) {
            return NextResponse.next();
          }
        }
      }

      currentUsername = user?.username || "anonymous";

      if (!user) {
        if (isApi) {
          appendTrafficLog({
            username: "anonymous",
            ip,
            category: "AUTH",
            method,
            path: fullPath,
            status: 401,
            userAgent,
            authType: "anonymous",
            detail: "API request tanpa sesi atau token valid",
          });
          return NextResponse.json({ error: "Sesi atau token API tidak valid." }, { status: 401 });
        }
        appendTrafficLog({
          username: "anonymous",
          ip,
          category: "AUTH",
          method,
          path: fullPath,
          status: 307,
          userAgent,
          authType: "anonymous",
          detail: "Redirect ke /login (belum login)",
        });
        const loginUrl = req.nextUrl.clone();
        loginUrl.pathname = "/login";
        loginUrl.searchParams.set("next", pathname);
        return NextResponse.redirect(loginUrl);
      }

      const requiredPerm = mapRouteToPermission(pathname);
      if (requiredPerm && !hasPermission(user, requiredPerm)) {
        if (isApi) {
          appendTrafficLog({
            username: user.username,
            ip,
            category: "RBAC",
            method,
            path: fullPath,
            status: 403,
            userAgent,
            authType,
            tokenId: tokenInfo?.id,
            tokenName: tokenInfo?.name,
            detail: `Akses ditolak: butuh izin ${requiredPerm}`,
          });
          return NextResponse.json({ error: `Akses ditolak (butuh izin: ${requiredPerm}).` }, { status: 403 });
        }
        appendTrafficLog({
          username: user.username,
          ip,
          category: "RBAC",
          method,
          path: fullPath,
          status: 307,
          userAgent,
          authType,
          detail: `Redirect ke / (butuh izin: ${requiredPerm})`,
        });
        const homeUrl = req.nextUrl.clone();
        homeUrl.pathname = "/";
        homeUrl.searchParams.set("forbidden", requiredPerm);
        return NextResponse.redirect(homeUrl);
      }
    } else {
      currentUsername = user?.username || "anonymous";
    }
  }

  const refused = dataRootGate(pathname, careerOpsRoot);
  if (refused?.api) {
    appendTrafficLog({
      username: currentUsername,
      ip,
      category: "SYSTEM",
      method,
      path: fullPath,
      status: 400,
      userAgent,
      detail: refused.message,
    });
    return NextResponse.json({ error: refused.message }, { status: 400 });
  }
  if (refused) {
    appendTrafficLog({
      username: currentUsername,
      ip,
      category: "SYSTEM",
      method,
      path: fullPath,
      status: 400,
      userAgent,
      detail: refused.message,
    });
    return new NextResponse(refusalPage(refused.message), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  if (!isApi) {
    appendTrafficLog({
      username: currentUsername,
      ip,
      category: "PAGE",
      method,
      path: fullPath,
      status: 200,
      userAgent,
      authType: currentUsername === "anonymous" ? "anonymous" : "session",
      detail: `Akses halaman ${pathname}`,
    });
  }

  return NextResponse.next();
}

export const config = { matcher: "/((?!_next/static|_next/image|favicon.ico).*)" };
