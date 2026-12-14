import { NextResponse, type NextRequest } from "next/server";
import {
  ALL_PERMISSIONS,
  getAllPermissionsList,
  hasPermission,
  loadRolesDb,
  sanitizePermissionsList,
  saveRolesDb,
} from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (actor) => {
      const rolesDb = await loadRolesDb();
      return NextResponse.json({
        roles: rolesDb.roles,
        allPermissions: getAllPermissionsList(rolesDb),
        customPermissions: rolesDb.customPermissions || [],
        capabilities: {
          create: hasPermission(actor, "admin_roles_create"),
          edit: hasPermission(actor, "admin_roles_edit"),
          delete: hasPermission(actor, "admin_roles_delete"),
        },
      });
    },
    "admin_roles",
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
      const action = String(body.action || "save");
      const rolesDb = await loadRolesDb();
      const customPerms = rolesDb.customPermissions || [];

      if (action === "create_acl") {
        if (!hasPermission(actor, "admin_roles_create")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin_roles_create." }, { status: 403 });
        }
        const acl = String(body.acl || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
        if (!/^[a-z][a-z0-9_]{2,48}$/.test(acl)) {
          return NextResponse.json({ error: "Nama ACL harus 3-49 karakter (huruf kecil, angka, underscore)." }, { status: 400 });
        }
        const existingAll = getAllPermissionsList(rolesDb);
        if (existingAll.includes(acl)) {
          return NextResponse.json({ error: "ACL sudah terdaftar." }, { status: 409 });
        }
        rolesDb.customPermissions = [...customPerms, acl];
        await await await await await saveRolesDb(rolesDb);
        return NextResponse.json({
          ok: true,
          allPermissions: getAllPermissionsList(rolesDb),
          customPermissions: rolesDb.customPermissions,
        });
      }

      if (action === "delete_acl") {
        if (!hasPermission(actor, "admin_roles_delete")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin_roles_delete." }, { status: 403 });
        }
        const acl = String(body.acl || "").trim();
        if ((ALL_PERMISSIONS as readonly string[]).includes(acl)) {
          return NextResponse.json({ error: "ACL bawaan sistem tidak dapat dihapus." }, { status: 400 });
        }
        rolesDb.customPermissions = customPerms.filter((x) => x !== acl);
        rolesDb.roles = rolesDb.roles.map((r) => ({
          ...r,
          permissions: r.permissions.filter((p) => p !== acl),
        }));
        saveRolesDb(rolesDb);
        return NextResponse.json({
          ok: true,
          roles: rolesDb.roles,
          allPermissions: getAllPermissionsList(rolesDb),
          customPermissions: rolesDb.customPermissions,
        });
      }

      const id = String(body.id || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (!id) {
        return NextResponse.json({ error: "ID role tidak valid." }, { status: 400 });
      }

      if (action === "delete") {
        if (!hasPermission(actor, "admin_roles_delete")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin_roles_delete." }, { status: 403 });
        }
        const existing = rolesDb.roles.find((r) => r.id === id);
        if (!existing) return NextResponse.json({ error: "Role tidak ditemukan." }, { status: 404 });
        if (id === "admin") {
          return NextResponse.json({ error: "Role Administrator utama tidak dapat dihapus." }, { status: 400 });
        }
        rolesDb.roles = rolesDb.roles.filter((r) => r.id !== id);
        saveRolesDb(rolesDb);
        return NextResponse.json({ ok: true, roles: rolesDb.roles });
      }

      const idx = rolesDb.roles.findIndex((r) => r.id === id);
      if (action === "create" || idx === -1) {
        if (!hasPermission(actor, "admin_roles_create")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin_roles_create." }, { status: 403 });
        }
        if (idx !== -1) {
          return NextResponse.json({ error: "ID role sudah digunakan." }, { status: 409 });
        }
        const name = String(body.name || id).trim();
        const description = String(body.description || "").trim();
        const permissions = sanitizePermissionsList(body.permissions, customPerms);
        rolesDb.roles.push({ id, name, description, isSystem: false, permissions });
        saveRolesDb(rolesDb);
        return NextResponse.json({ ok: true, roles: rolesDb.roles });
      }

      if (!hasPermission(actor, "admin_roles_edit")) {
        return NextResponse.json({ error: "Akses ditolak: butuh izin admin_roles_edit." }, { status: 403 });
      }
      const name = String(body.name || rolesDb.roles[idx].name || id).trim();
      const description = String(body.description ?? rolesDb.roles[idx].description ?? "").trim();
      const permissions = sanitizePermissionsList(body.permissions, customPerms);
      rolesDb.roles[idx] = {
        ...rolesDb.roles[idx],
        name,
        description,
        permissions,
      };
      saveRolesDb(rolesDb);
      return NextResponse.json({ ok: true, roles: rolesDb.roles });
    },
    "admin_roles",
  );
}
