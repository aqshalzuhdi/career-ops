import { AsyncLocalStorage } from "node:async_hooks";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import {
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
    return authenticateCookie(sid);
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

export function getClientIpFromRequest(req: NextRequest): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "-";
}

export async function withApiAuth(
  req: NextRequest | Request,
  handler: (user: AuthenticatedUser | null) => Promise<Response> | Response,
  explicitPermission?: string | null,
): Promise<Response> {
  if (!isMultiUserEnabled()) {
    return handler(null);
  }

  const nextReq = req as NextRequest;
  const sid =
    typeof nextReq.cookies?.get === "function"
      ? nextReq.cookies.get("cops_sid")?.value
      : parseCookieHeader(req.headers.get("cookie") || "").cops_sid;

  const user = authenticateCookie(sid);
  const url = new URL(req.url);
  const perm = explicitPermission !== undefined ? explicitPermission : mapRouteToPermission(url.pathname);

  if (!user) {
    return NextResponse.json({ error: "Sesi tidak valid atau belum login." }, { status: 401 });
  }

  if (perm && !hasPermission(user, perm)) {
    appendTrafficLog({
      username: user.username,
      ip: "headers" in req ? getClientIpFromRequest(nextReq) : "-",
      category: "RBAC",
      method: req.method,
      path: url.pathname,
      status: 403,
      detail: `Akses ditolak: butuh izin ${perm}`,
    });
    return NextResponse.json({ error: `Akses ditolak (butuh izin: ${perm}).` }, { status: 403 });
  }

  const res = await userAls.run(user, () => handler(user));
  const method = req.method.toUpperCase();
  const shouldLog =
    (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") ||
    url.pathname === "/api/cv-pdf" ||
    url.pathname === "/api/cover-pdf";
  if (shouldLog && !url.pathname.startsWith("/api/admin/logs")) {
    appendTrafficLog({
      username: user.username,
      ip: "headers" in req ? getClientIpFromRequest(nextReq) : "-",
      category: classifyActivityCategory(url.pathname),
      method,
      path: url.pathname,
      status: res.status,
      detail: `${method} ${url.pathname} (${res.status})`,
    });
  }
  return res;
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

function classifyActivityCategory(pathname: string): string {
  if (pathname.startsWith("/api/auth/")) return "AUTH";
  if (pathname.startsWith("/api/admin/")) return "ADMIN";
  if (pathname.startsWith("/api/fm")) return "FILES";
  if (pathname.startsWith("/api/application-kit") || pathname.startsWith("/api/workspace")) return "WORKSPACE";
  if (
    pathname.startsWith("/api/pipeline") ||
    pathname.startsWith("/api/status") ||
    pathname.startsWith("/api/tracker") ||
    pathname.startsWith("/api/followups") ||
    pathname.startsWith("/api/apply")
  ) return "PIPELINE";
  if (
    pathname.startsWith("/api/cv") ||
    pathname.startsWith("/api/cover-pdf") ||
    pathname.startsWith("/api/templates") ||
    pathname.startsWith("/api/documents") ||
    pathname.startsWith("/api/output")
  ) return "CV";
  if (pathname.startsWith("/api/portals") || pathname.startsWith("/api/explore") || pathname.startsWith("/api/scheduled-jobs")) return "SCAN";
  if (pathname.startsWith("/api/run") || pathname.startsWith("/api/assistant")) return "AI";
  return "API";
}
