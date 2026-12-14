import { NextResponse, type NextRequest } from "next/server";
import {
  appendTrafficLog,
  createSession,
  ensureUserWorkspace,
  loadRolesDb,
  loadUsersDb,
  resolveUserRole,
  saveUsersDb,
  verifyPassword,
} from "@/lib/auth-rbac";
import { getClientIpFromRequest } from "@/lib/user-context";

export async function POST(req: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const username = String(body.username || "").trim().toLowerCase();
  const password = String(body.password || "");
  const clientIp = getClientIpFromRequest(req);

  const db = await loadUsersDb();
  const user = db.users.find((u) => u.username === username);

  if (!user || user.active === false || !verifyPassword(password, user.salt, user.passwordHash)) {
    appendTrafficLog({
      username: username || "unknown",
      ip: clientIp,
      category: "AUTH",
      method: "POST",
      path: "/api/auth/login",
      status: 401,
      detail: "Login gagal: kredensial salah atau akun nonaktif",
    });
    return NextResponse.json({ error: "Username atau password salah, atau akun dinonaktifkan." }, { status: 401 });
  }

  user.lastLoginAt = new Date().toISOString();
  await saveUsersDb(db);
  ensureUserWorkspace(user.username);

  const rolesDb = await loadRolesDb();
  const resolved = resolveUserRole(user, rolesDb);
  const sid = await createSession(user.username);

  appendTrafficLog({
    username: user.username,
    ip: clientIp,
    category: "AUTH",
    method: "POST",
    path: "/api/auth/login",
    status: 200,
    detail: `Login berhasil (role: ${resolved.roleId})`,
  });

  const res = NextResponse.json({
    ok: true,
    user: {
      username: user.username,
      displayName: user.displayName || user.username,
      role: resolved.roleId,
      roleName: resolved.roleName,
      permissions: resolved.permissions,
    },
  });
  res.cookies.set("cops_sid", sid, {
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    maxAge: 604800,
  });
  return res;
}
