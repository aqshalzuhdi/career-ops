import fs from "node:fs";
import { NextResponse, type NextRequest } from "next/server";
import {
  ensureUserWorkspace,
  getUserDir,
  hashPassword,
  loadRolesDb,
  loadUsersDb,
  resolveUserRole,
  saveUsersDb,
} from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    () => {
      const db = loadUsersDb();
      const rolesDb = loadRolesDb();
      const users = db.users.map((u) => {
        const resolved = resolveUserRole(u, rolesDb);
        return {
          username: u.username,
          displayName: u.displayName || u.username,
          role: resolved.roleId,
          roleName: resolved.roleName,
          active: u.active !== false,
          createdAt: u.createdAt || null,
          lastLoginAt: u.lastLoginAt || null,
        };
      });
      return NextResponse.json({ users });
    },
    "admin_users",
  );
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (actor) => {
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const action = String(body.action || "create");
      const username = String(body.username || "").trim().toLowerCase();
      const db = loadUsersDb();
      const rolesDb = loadRolesDb();

      if (action === "create") {
        if (!/^[a-z0-9_-]{3,24}$/.test(username)) {
          return NextResponse.json({ error: "Username harus 3-24 karakter (huruf kecil, angka, _ atau -)." }, { status: 400 });
        }
        const password = String(body.password || "");
        if (password.length < 6) {
          return NextResponse.json({ error: "Password minimal 6 karakter." }, { status: 400 });
        }
        if (db.users.some((u) => u.username === username)) {
          return NextResponse.json({ error: "Username sudah ada." }, { status: 409 });
        }
        const roleId = String(body.role || "operator");
        if (!rolesDb.roles.some((r) => r.id === roleId)) {
          return NextResponse.json({ error: "Role tidak ditemukan." }, { status: 400 });
        }
        const { salt, hash } = hashPassword(password);
        db.users.push({
          username,
          displayName: String(body.displayName || username).trim(),
          role: roleId,
          active: true,
          salt,
          passwordHash: hash,
          createdAt: new Date().toISOString(),
          lastLoginAt: null,
        });
        saveUsersDb(db);
        ensureUserWorkspace(username);
        return NextResponse.json({ ok: true }, { status: 201 });
      }

      const target = db.users.find((u) => u.username === username);
      if (!target) {
        return NextResponse.json({ error: "Pengguna tidak ditemukan." }, { status: 404 });
      }

      if (action === "update") {
        if (typeof body.displayName === "string" && body.displayName.trim()) {
          target.displayName = body.displayName.trim();
        }
        if (typeof body.role === "string" && rolesDb.roles.some((r) => r.id === body.role)) {
          if (actor && target.username === actor.username && body.role !== "admin") {
            return NextResponse.json({ error: "Tidak bisa menurunkan role diri sendiri." }, { status: 400 });
          }
          target.role = body.role;
        }
        if (typeof body.active === "boolean") {
          if (actor && target.username === actor.username && !body.active) {
            return NextResponse.json({ error: "Tidak bisa menonaktifkan akun sendiri." }, { status: 400 });
          }
          target.active = body.active;
        }
        if (typeof body.password === "string" && body.password.length >= 6) {
          const { salt, hash } = hashPassword(body.password);
          target.salt = salt;
          target.passwordHash = hash;
        }
        saveUsersDb(db);
        return NextResponse.json({ ok: true });
      }

      if (action === "delete") {
        if (actor && target.username === actor.username) {
          return NextResponse.json({ error: "Tidak bisa menghapus akun sendiri." }, { status: 400 });
        }
        if (target.username === "admin") {
          return NextResponse.json({ error: "Akun admin utama tidak dapat dihapus." }, { status: 400 });
        }
        db.users = db.users.filter((u) => u.username !== username);
        saveUsersDb(db);
        if (body.deleteData === true) {
          fs.rmSync(getUserDir(username), { recursive: true, force: true });
        }
        return NextResponse.json({ ok: true });
      }

      return NextResponse.json({ error: "Aksi tidak dikenal." }, { status: 400 });
    },
    "admin_users",
  );
}
