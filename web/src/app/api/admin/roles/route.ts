import { NextResponse, type NextRequest } from "next/server";
import {
  ALL_PERMISSIONS,
  getAllPermissionsList,
  hasPermission,
  loadRolesDb,
  sanitizePermissionsList,
  saveRolesDb,
} from "@/lib/auth-rbac";
import { getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { withApiAuth } from "@/lib/user-context";

const PERM_KEY_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

async function renamePermissionInApiTokens(oldId: string, newId: string): Promise<void> {
  if (!oldId || !newId || oldId === newId) return;
  if (!isMysqlEnabled()) return;
  const pool = getMysqlPool();
  const [rows] = await pool.query("SELECT id, acls FROM co_api_tokens");
  const list = Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
  for (const row of list) {
    const id = String(row.id || "");
    let acls: string[] = [];
    try {
      acls = typeof row.acls === "string" ? (JSON.parse(row.acls) as string[]) : Array.isArray(row.acls) ? (row.acls as string[]) : [];
    } catch {
      acls = [];
    }
    if (acls.includes(oldId)) {
      const next = [...new Set(acls.map((x) => (x === oldId ? newId : x)))];
      await pool.execute("UPDATE co_api_tokens SET acls = ? WHERE id = ?", [JSON.stringify(next), id]);
    }
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (actor) => {
      if (!hasPermission(actor, "admin.roles.read") && !hasPermission(actor, "admin.permissions.read")) {
        return NextResponse.json({ error: "Akses ditolak: butuh izin admin.roles.read." }, { status: 403 });
      }
      const rolesDb = await loadRolesDb();
      return NextResponse.json({
        roles: rolesDb.roles,
        allPermissions: getAllPermissionsList(rolesDb),
        permissions: rolesDb.permissionEntries || [],
        customPermissions: rolesDb.customPermissions || [],
        permissionAliases: rolesDb.permissionAliases || {},
        capabilities: {
          create: hasPermission(actor, "admin.roles.create"),
          edit: hasPermission(actor, "admin.roles.update"),
          delete: hasPermission(actor, "admin.roles.delete"),
        },
        permissionCapabilities: {
          read: hasPermission(actor, "admin.permissions.read"),
          create: hasPermission(actor, "admin.permissions.create"),
          edit: hasPermission(actor, "admin.permissions.update"),
          delete: hasPermission(actor, "admin.permissions.delete"),
        },
      });
    },
    "admin.roles.read",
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
      const entries = rolesDb.permissionEntries ? [...rolesDb.permissionEntries] : [];
      const aliases = { ...(rolesDb.permissionAliases || {}) };
      const customPerms = rolesDb.customPermissions || [];

      if (action === "create_acl") {
        if (!hasPermission(actor, "admin.permissions.create")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.permissions.create." }, { status: 403 });
        }
        const acl = String(body.acl || "").trim().toLowerCase().replace(/\s+/g, "_");
        const description = String(body.description || "").trim();
        if (!PERM_KEY_RE.test(acl)) {
          return NextResponse.json(
            { error: "Format permission harus <modul>.<fitur>.<aksi> (huruf kecil, angka, underscore, contoh: report.pdf.export)." },
            { status: 400 },
          );
        }
        const existingAll = getAllPermissionsList(rolesDb);
        if (existingAll.includes(acl)) {
          return NextResponse.json({ error: "Permission sudah terdaftar." }, { status: 409 });
        }
        entries.push({ id: acl, description, isSystem: false });
        rolesDb.permissionEntries = entries;
        rolesDb.customPermissions = entries.filter((e) => !e.isSystem).map((e) => e.id);
        await saveRolesDb(rolesDb);
        return NextResponse.json({
          ok: true,
          allPermissions: getAllPermissionsList(rolesDb),
          permissions: rolesDb.permissionEntries,
          customPermissions: rolesDb.customPermissions,
        });
      }

      if (action === "update_acl") {
        if (!hasPermission(actor, "admin.permissions.update")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.permissions.update." }, { status: 403 });
        }
        const oldId = String(body.oldId || body.acl || "").trim();
        const newId = String(body.newId || oldId).trim().toLowerCase().replace(/\s+/g, "_");
        const description = String(body.description ?? "").trim();
        if (!oldId || !PERM_KEY_RE.test(newId)) {
          return NextResponse.json(
            { error: "Format permission harus <modul>.<fitur>.<aksi> (huruf kecil, angka, underscore)." },
            { status: 400 },
          );
        }
        const targetIdx = entries.findIndex((e) => e.id === oldId);
        if (targetIdx === -1) {
          return NextResponse.json({ error: "Permission tidak ditemukan." }, { status: 404 });
        }
        if (newId !== oldId && entries.some((e) => e.id === newId)) {
          return NextResponse.json({ error: "Nama permission baru sudah digunakan." }, { status: 409 });
        }

        const target = entries[targetIdx];
        const canonicalId =
          target.canonicalId ||
          aliases[oldId] ||
          ((ALL_PERMISSIONS as readonly string[]).includes(oldId) ? oldId : undefined);

        if (newId !== oldId) {
          if (canonicalId) {
            delete aliases[oldId];
            if (newId !== canonicalId) {
              aliases[newId] = canonicalId;
            }
          }
          rolesDb.roles = rolesDb.roles.map((r) => ({
            ...r,
            permissions: [...new Set(r.permissions.map((p) => (p === oldId ? newId : p)))],
          }));
          await renamePermissionInApiTokens(oldId, newId);
        }

        entries[targetIdx] = {
          ...target,
          id: newId,
          description,
          ...(canonicalId && newId !== canonicalId ? { canonicalId } : {}),
        };
        if (newId === canonicalId) {
          delete entries[targetIdx].canonicalId;
        }

        rolesDb.permissionEntries = entries;
        rolesDb.permissionAliases = aliases;
        rolesDb.customPermissions = entries.filter((e) => !e.isSystem).map((e) => e.id);
        await saveRolesDb(rolesDb);
        return NextResponse.json({
          ok: true,
          roles: rolesDb.roles,
          allPermissions: getAllPermissionsList(rolesDb),
          permissions: rolesDb.permissionEntries,
          customPermissions: rolesDb.customPermissions,
          permissionAliases: rolesDb.permissionAliases,
        });
      }

      if (action === "delete_acl") {
        if (!hasPermission(actor, "admin.permissions.delete")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.permissions.delete." }, { status: 403 });
        }
        const acl = String(body.acl || "").trim();
        const target = entries.find((e) => e.id === acl);
        if (target?.isSystem || (ALL_PERMISSIONS as readonly string[]).includes(acl) || Boolean(aliases[acl])) {
          return NextResponse.json({ error: "Permission bawaan sistem tidak dapat dihapus, hanya dapat diedit." }, { status: 400 });
        }
        rolesDb.permissionEntries = entries.filter((e) => e.id !== acl);
        rolesDb.customPermissions = customPerms.filter((x) => x !== acl);
        rolesDb.roles = rolesDb.roles.map((r) => ({
          ...r,
          permissions: r.permissions.filter((p) => p !== acl),
        }));
        await saveRolesDb(rolesDb);
        return NextResponse.json({
          ok: true,
          roles: rolesDb.roles,
          allPermissions: getAllPermissionsList(rolesDb),
          permissions: rolesDb.permissionEntries,
          customPermissions: rolesDb.customPermissions,
        });
      }

      const id = String(body.id || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (!id) {
        return NextResponse.json({ error: "ID role tidak valid." }, { status: 400 });
      }

      if (action === "delete") {
        if (!hasPermission(actor, "admin.roles.delete")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.roles.delete." }, { status: 403 });
        }
        const existing = rolesDb.roles.find((r) => r.id === id);
        if (!existing) return NextResponse.json({ error: "Role tidak ditemukan." }, { status: 404 });
        if (id === "admin") {
          return NextResponse.json({ error: "Role Administrator utama tidak dapat dihapus." }, { status: 400 });
        }
        rolesDb.roles = rolesDb.roles.filter((r) => r.id !== id);
        await saveRolesDb(rolesDb);
        return NextResponse.json({ ok: true, roles: rolesDb.roles });
      }

      const allowedList = getAllPermissionsList(rolesDb);
      const idx = rolesDb.roles.findIndex((r) => r.id === id);
      if (action === "create" || idx === -1) {
        if (!hasPermission(actor, "admin.roles.create")) {
          return NextResponse.json({ error: "Akses ditolak: butuh izin admin.roles.create." }, { status: 403 });
        }
        if (idx !== -1) {
          return NextResponse.json({ error: "ID role sudah digunakan." }, { status: 409 });
        }
        const name = String(body.name || id).trim();
        const description = String(body.description || "").trim();
        const permissions = sanitizePermissionsList(body.permissions, customPerms, allowedList);
        rolesDb.roles.push({ id, name, description, isSystem: false, permissions });
        await saveRolesDb(rolesDb);
        return NextResponse.json({ ok: true, roles: rolesDb.roles });
      }

      if (!hasPermission(actor, "admin.roles.update")) {
        return NextResponse.json({ error: "Akses ditolak: butuh izin admin.roles.update." }, { status: 403 });
      }
      const name = String(body.name || rolesDb.roles[idx].name || id).trim();
      const description = String(body.description ?? rolesDb.roles[idx].description ?? "").trim();
      const permissions = sanitizePermissionsList(body.permissions, customPerms, allowedList);
      rolesDb.roles[idx] = {
        ...rolesDb.roles[idx],
        name,
        description,
        permissions,
      };
      await saveRolesDb(rolesDb);
      return NextResponse.json({ ok: true, roles: rolesDb.roles });
    },
    "admin.roles.read",
  );
}
