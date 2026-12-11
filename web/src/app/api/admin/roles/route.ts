import { NextResponse, type NextRequest } from "next/server";
import {
  ALL_PERMISSIONS,
  loadRolesDb,
  sanitizePermissionsList,
  saveRolesDb,
} from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    () => {
      const rolesDb = loadRolesDb();
      return NextResponse.json({
        roles: rolesDb.roles,
        allPermissions: ALL_PERMISSIONS,
      });
    },
    "admin_roles",
  );
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async () => {
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const action = String(body.action || "save");
      const rolesDb = loadRolesDb();
      const id = String(body.id || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");

      if (!id) {
        return NextResponse.json({ error: "ID role tidak valid." }, { status: 400 });
      }

      if (action === "delete") {
        const existing = rolesDb.roles.find((r) => r.id === id);
        if (!existing) return NextResponse.json({ error: "Role tidak ditemukan." }, { status: 404 });
        if (existing.isSystem || id === "admin") {
          return NextResponse.json({ error: "Role sistem tidak dapat dihapus." }, { status: 400 });
        }
        rolesDb.roles = rolesDb.roles.filter((r) => r.id !== id);
        saveRolesDb(rolesDb);
        return NextResponse.json({ ok: true });
      }

      const name = String(body.name || id).trim();
      const description = String(body.description || "").trim();
      const permissions =
        id === "admin" ? [...ALL_PERMISSIONS] : sanitizePermissionsList(body.permissions);

      const idx = rolesDb.roles.findIndex((r) => r.id === id);
      if (idx === -1) {
        rolesDb.roles.push({ id, name, description, isSystem: false, permissions });
      } else {
        rolesDb.roles[idx] = {
          ...rolesDb.roles[idx],
          name,
          description,
          permissions,
        };
      }
      saveRolesDb(rolesDb);
      return NextResponse.json({ ok: true, roles: rolesDb.roles });
    },
    "admin_roles",
  );
}
