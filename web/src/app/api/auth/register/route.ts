import { NextResponse, type NextRequest } from "next/server";
import {
  appendTrafficLog,
  createSession,
  ensureUserWorkspace,
  hashPassword,
  loadMasterConfig,
  loadRolesDb,
  loadUsersDb,
  resolveUserRole,
  saveUsersDb,
} from "@/lib/auth-rbac";
import { getClientIpFromRequest } from "@/lib/user-context";

export async function POST(req: NextRequest) {
  const masterCfg = await loadMasterConfig();
  if (!masterCfg.allowRegistration) {
    return NextResponse.json({ error: "Registrasi mandiri dinonaktifkan oleh administrator." }, { status: 403 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  const username = String(body.username || "").trim().toLowerCase();
  const displayName = String(body.displayName || username).trim();
  const password = String(body.password || "");

  if (!/^[a-z0-9_-]{3,24}$/.test(username)) {
    return NextResponse.json({ error: "Username harus 3-24 karakter (huruf kecil, angka, _ atau -)." }, { status: 400 });
  }
  if (password.length < 6) {
    return NextResponse.json({ error: "Password minimal 6 karakter." }, { status: 400 });
  }

  const db = await loadUsersDb();
  if (db.users.some((u) => u.username === username)) {
    return NextResponse.json({ error: "Username sudah terdaftar." }, { status: 409 });
  }

  const rolesDb = await loadRolesDb();
  const targetRole = rolesDb.roles.some((r) => r.id === masterCfg.defaultRole) ? masterCfg.defaultRole : "operator";
  const resolved = resolveUserRole({ role: targetRole }, rolesDb);
  const { salt, hash } = hashPassword(password);

  db.users.push({
    username,
    displayName,
    role: resolved.roleId,
    active: true,
    salt,
    passwordHash: hash,
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  });
  await saveUsersDb(db);
  ensureUserWorkspace(username);

  const sid = await createSession(username);
  appendTrafficLog({
    username,
    ip: getClientIpFromRequest(req),
    category: "AUTH",
    method: "POST",
    path: "/api/auth/register",
    status: 201,
    detail: `Registrasi mandiri berhasil (role: ${resolved.roleId})`,
  });

  const res = NextResponse.json(
    {
      ok: true,
      user: {
        username,
        displayName,
        role: resolved.roleId,
        roleName: resolved.roleName,
        permissions: resolved.permissions,
      },
    },
    { status: 201 },
  );
  res.cookies.set("cops_sid", sid, {
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    maxAge: 604800,
  });
  return res;
}
