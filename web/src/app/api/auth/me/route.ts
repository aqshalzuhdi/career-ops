import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog, authenticateCookie, isMultiUserEnabled, loadMasterConfig } from "@/lib/auth-rbac";
import { getClientIpFromRequest } from "@/lib/user-context";

export async function GET(req: NextRequest) {
  const startedAt = Date.now();
  const ip = getClientIpFromRequest(req);
  const userAgent = req.headers.get("user-agent") || "";
  const masterCfg = await loadMasterConfig();
  if (!isMultiUserEnabled()) {
    appendTrafficLog({
      username: "local",
      ip,
      category: "AUTH",
      method: "GET",
      path: "/api/auth/me",
      status: 200,
      durationMs: Date.now() - startedAt,
      userAgent,
      detail: "GET /api/auth/me (200)",
    });
    return NextResponse.json({
      multiUser: false,
      allowRegistration: false,
      user: {
        username: "local",
        displayName: "Local User",
        role: "admin",
        roleName: "Administrator",
        permissions: ["*"],
      },
    });
  }

  const sid = req.cookies.get("cops_sid")?.value;
  const user = await authenticateCookie(sid);
  if (!user) {
    appendTrafficLog({
      username: "anonymous",
      ip,
      category: "AUTH",
      method: "GET",
      path: "/api/auth/me",
      status: 401,
      durationMs: Date.now() - startedAt,
      userAgent,
      detail: "GET /api/auth/me (401)",
    });
    return NextResponse.json(
      { multiUser: true, allowRegistration: masterCfg.allowRegistration, user: null },
      { status: 401 },
    );
  }

  appendTrafficLog({
    username: user.username,
    ip,
    category: "AUTH",
    method: "GET",
    path: "/api/auth/me",
    status: 200,
    durationMs: Date.now() - startedAt,
    userAgent,
    detail: "GET /api/auth/me (200)",
  });

  return NextResponse.json({
    multiUser: true,
    allowRegistration: masterCfg.allowRegistration,
    user: {
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      roleName: user.roleName,
      permissions: user.permissions,
    },
  });
}
