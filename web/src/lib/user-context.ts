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

  return userAls.run(user, () => handler(user));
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
