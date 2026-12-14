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
  authenticateCookie,
  hasPermission,
  isMultiUserEnabled,
  mapRouteToPermission,
} from "@/lib/auth-rbac";
import { getClientIpFromRequest } from "@/lib/user-context";

export function proxy(req: NextRequest) {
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
      detail: `Origin guard: ${decision.reason}`,
    });
    return NextResponse.json({ error: decision.reason }, { status: decision.status });
  }

  let currentUsername = "local";

  if (isMultiUserEnabled()) {
    const sid = req.cookies.get("cops_sid")?.value;
    const user = authenticateCookie(sid);
    currentUsername = user?.username || "anonymous";

    const isPublic =
      pathname === "/login" ||
      pathname.startsWith("/api/auth/") ||
      pathname === "/api/version";

    if (!isPublic) {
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
            detail: "API request tanpa sesi valid",
          });
          return NextResponse.json({ error: "Sesi tidak valid atau belum login." }, { status: 401 });
        }
        appendTrafficLog({
          username: "anonymous",
          ip,
          category: "AUTH",
          method,
          path: fullPath,
          status: 307,
          userAgent,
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
          detail: `Redirect ke / (butuh izin: ${requiredPerm})`,
        });
        const homeUrl = req.nextUrl.clone();
        homeUrl.pathname = "/";
        homeUrl.searchParams.set("forbidden", requiredPerm);
        return NextResponse.redirect(homeUrl);
      }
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
      detail: `Akses halaman ${pathname}`,
    });
  }

  return NextResponse.next();
}

export const config = { matcher: "/((?!_next/static|_next/image|favicon.ico).*)" };
