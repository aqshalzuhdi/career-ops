import fs from "node:fs";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import {
  ensureUserWorkspace,
  getUserDir,
  hashPassword,
  hasPermission,
  loadRolesDb,
  loadUserEnvAsync,
  loadUsersDb,
  resolveUserRole,
  saveUsersDb,
} from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import { clearAllUserFilesFromU3 } from "@/lib/u3-storage";

async function readWorkspaceStats(username: string) {
  try {
    const dir = getUserDir(username);
    const reportsDir = path.join(dir, "reports");
    const docsDir = path.join(dir, "documents");
    const appsPath = path.join(dir, "data", "applications.md");
    const reportCount = fs.existsSync(reportsDir) ? fs.readdirSync(reportsDir).length : 0;
    const docCount = fs.existsSync(docsDir) ? fs.readdirSync(docsDir).length : 0;
    let appCount = 0;
    if (fs.existsSync(appsPath)) {
      const lines = fs.readFileSync(appsPath, "utf8").split(/\r?\n/);
      appCount = lines.filter((l) => /^\|\s*\d+\s*\|/.test(l)).length;
    }
    const envKeys = Object.keys(await loadUserEnvAsync(username));
    return { appCount, reportCount, docCount, envKeys };
  } catch {
    return { appCount: 0, reportCount: 0, docCount: 0, envKeys: [] as string[] };
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (actor) => {
      const db = await loadUsersDb();
      const rolesDb = await loadRolesDb();
      const canFull = hasPermission(actor, "admin.users.detail_full");
      const canMin = hasPermission(actor, "admin.users.detail_minimal") || hasPermission(actor, "admin.users.detail_minimal");
      const detailMode = canFull ? "full" : canMin ? "minimalist" : "none";

      const users = await Promise.all(db.users.map(async (u) => {
        const resolved = resolveUserRole(u, rolesDb);
        const base = {
          username: u.username,
          displayName: u.displayName || u.username,
          role: resolved.roleId,
          roleName: resolved.roleName,
          active: u.active !== false,
        };
        if (detailMode === "full") {
          return {
            ...base,
            createdAt: u.createdAt || null,
            lastLoginAt: u.lastLoginAt || null,
            workspaceStats: await readWorkspaceStats(u.username),
          };
        }
        return {
          ...base,
          createdAt: null,
          lastLoginAt: null,
        };
      }));

      return NextResponse.json({
        users,
        detailMode,
        roles: rolesDb.roles.map((r) => ({ id: r.id, name: r.name })),
        capabilities: {
          create: hasPermission(actor, "admin.users.create"),
          edit: hasPermission(actor, "admin.users.update"),
          role: hasPermission(actor, "admin.users.permission"),
          deactivate: hasPermission(actor, "admin.users.permission"),
          delete: hasPermission(actor, "admin.users.delete"),
          detail: detailMode,
        },
      });
    },
    "admin.users.read",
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
      const db = await loadUsersDb();
      const rolesDb = await loadRolesDb();

      if (action === "create") {
        if (!hasPermission(actor, "admin.users.create")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.users.create." }, { status: 403 });
        }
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
        await saveUsersDb(db);
        ensureUserWorkspace(username);
        return NextResponse.json({ ok: true }, { status: 201 });
      }

      const target = db.users.find((u) => u.username === username);
      if (!target) {
        return NextResponse.json({ error: "Pengguna tidak ditemukan." }, { status: 404 });
      }

      if (action === "update") {
        if (typeof body.displayName === "string" || typeof body.password === "string") {
          if (!hasPermission(actor, "admin.users.update")) {
            return NextResponse.json({ error: "Akses ditolak: butuh izin admin.users.update." }, { status: 403 });
          }
        }
        if (typeof body.role === "string") {
          if (!hasPermission(actor, "admin.users.permission")) {
            return NextResponse.json({ error: "Akses ditolak: butuh izin admin.users.permission." }, { status: 403 });
          }
          if (!rolesDb.roles.some((r) => r.id === body.role)) {
            return NextResponse.json({ error: "Role tidak ditemukan." }, { status: 400 });
          }
          if (actor && target.username === actor.username && body.role !== "admin") {
            return NextResponse.json({ error: "Tidak bisa menurunkan role diri sendiri." }, { status: 400 });
          }
          const activeAdmins = db.users.filter((u) => u.role === "admin" && u.active !== false);
          if (target.role === "admin" && target.active !== false && body.role !== "admin" && activeAdmins.length <= 1) {
            return NextResponse.json({ error: "Minimal harus ada 1 akun Administrator yang aktif." }, { status: 400 });
          }
          target.role = body.role;
        }
        if (typeof body.active === "boolean") {
          if (!hasPermission(actor, "admin.users.permission")) {
            return NextResponse.json({ error: "Akses ditolak: butuh izin admin.users.permission." }, { status: 403 });
          }
          if (actor && target.username === actor.username && !body.active) {
            return NextResponse.json({ error: "Tidak bisa menonaktifkan akun sendiri." }, { status: 400 });
          }
          const activeAdmins = db.users.filter((u) => u.role === "admin" && u.active !== false);
          if (target.role === "admin" && target.active !== false && !body.active && activeAdmins.length <= 1) {
            return NextResponse.json({ error: "Minimal harus ada 1 akun Administrator yang aktif." }, { status: 400 });
          }
          target.active = body.active;
        }
        if (typeof body.displayName === "string" && body.displayName.trim()) {
          target.displayName = body.displayName.trim();
        }
        if (typeof body.password === "string" && body.password.length > 0) {
          if (body.password.length < 6) {
            return NextResponse.json({ error: "Password baru minimal 6 karakter." }, { status: 400 });
          }
          const { salt, hash } = hashPassword(body.password);
          target.salt = salt;
          target.passwordHash = hash;
        }
        await saveUsersDb(db);
        return NextResponse.json({ ok: true });
      }

      if (action === "delete") {
        if (!hasPermission(actor, "admin.users.delete")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.users.delete." }, { status: 403 });
        }
        if (actor && target.username === actor.username) {
          return NextResponse.json({ error: "Tidak bisa menghapus akun sendiri." }, { status: 400 });
        }
        if (target.username === "admin") {
          return NextResponse.json({ error: "Akun admin utama tidak dapat dihapus." }, { status: 400 });
        }
        const activeAdmins = db.users.filter((u) => u.role === "admin" && u.active !== false);
        if (target.role === "admin" && target.active !== false && activeAdmins.length <= 1) {
          return NextResponse.json({ error: "Minimal harus ada 1 akun Administrator yang aktif." }, { status: 400 });
        }
        db.users = db.users.filter((u) => u.username !== username);
        await saveUsersDb(db);
        if (body.deleteData === true) {
          fs.rmSync(getUserDir(username), { recursive: true, force: true });
          await clearAllUserFilesFromU3(username);
        }
        return NextResponse.json({ ok: true });
      }

      return NextResponse.json({ error: "Aksi tidak dikenal." }, { status: 400 });
    },
    "admin.users.read",
  );
}