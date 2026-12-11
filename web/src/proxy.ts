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
  authenticateCookie,
  hasPermission,
  isMultiUserEnabled,
  mapRouteToPermission,
} from "@/lib/auth-rbac";

export function proxy(req: NextRequest) {
  const decision = checkRequest({
    secFetchSite: req.headers.get("sec-fetch-site"),
    origin: req.headers.get("origin"),
    host: req.headers.get("x-forwarded-host") || req.headers.get("host"),
    allowedHosts: parseAllowedHosts(process.env.CAREER_OPS_WEB_ALLOWED_HOSTS),
    allowedOrigins: parseAllowedOrigins(process.env.CAREER_OPS_ALLOWED_ORIGINS),
  });
  if (!decision.ok) {
    return NextResponse.json({ error: decision.reason }, { status: decision.status });
  }

  const pathname = req.nextUrl.pathname;

  if (isMultiUserEnabled()) {
    const isPublic =
      pathname === "/login" ||
      pathname.startsWith("/api/auth/") ||
      pathname === "/api/version";

    if (!isPublic) {
      const sid = req.cookies.get("cops_sid")?.value;
      const user = authenticateCookie(sid);
      if (!user) {
        if (pathname.startsWith("/api/")) {
          return NextResponse.json({ error: "Sesi tidak valid atau belum login." }, { status: 401 });
        }
        const loginUrl = req.nextUrl.clone();
        loginUrl.pathname = "/login";
        loginUrl.searchParams.set("next", pathname);
        return NextResponse.redirect(loginUrl);
      }

      const requiredPerm = mapRouteToPermission(pathname);
      if (requiredPerm && !hasPermission(user, requiredPerm)) {
        if (pathname.startsWith("/api/")) {
          return NextResponse.json({ error: `Akses ditolak (butuh izin: ${requiredPerm}).` }, { status: 403 });
        }
        const homeUrl = req.nextUrl.clone();
        homeUrl.pathname = "/";
        homeUrl.searchParams.set("forbidden", requiredPerm);
        return NextResponse.redirect(homeUrl);
      }
    }
  }

  const refused = dataRootGate(pathname, careerOpsRoot);
  if (refused?.api) {
    return NextResponse.json({ error: refused.message }, { status: 400 });
  }
  if (refused) {
    return new NextResponse(refusalPage(refused.message), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }
  return NextResponse.next();
}

export const config = { matcher: "/((?!_next/static|_next/image|favicon.ico).*)" };
