import { NextResponse, type NextRequest } from "next/server";
import {
  createApiToken,
  deleteUserApiToken,
  getAllPermissionsList,
  hasPermission,
  listUserApiTokens,
  loadRolesDb,
  regenerateUserApiToken,
  updateUserApiToken,
} from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";

export const dynamic = "force-dynamic";

async function resolveAllowedAcls(
  user: { role: string; permissions: string[] },
  requested: unknown,
): Promise<string[]> {
  const rolesDb = await loadRolesDb();
  const entries = rolesDb.permissionEntries || [];
  const all = entries.length > 0 ? entries.map((e) => e.id) : getAllPermissionsList(rolesDb);
  const owned =
    user.role === "admin"
      ? all
      : entries.length > 0
        ? entries.filter((e) => hasPermission(user, e.canonicalId || e.id)).map((e) => e.id)
        : all.filter((p) => hasPermission(user, p));
  if (!Array.isArray(requested)) return [];
  const clean = requested.map((x) => String(x).trim()).filter(Boolean);
  return clean.filter((p) => owned.includes(p));
}

function resolveDefaultTokenAcls(user: { role: string; permissions: string[] }): string[] {
  if (hasPermission(user, "api.tailored_cv.execute")) return ["api.tailored_cv.execute"];
  return ["api.tokens.read"];
}

function parseExpiresAt(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === "" || raw === "forever") {
    return { ok: true, value: null };
  }
  const str = String(raw).trim();
  const ts = Date.parse(str);
  if (!Number.isFinite(ts)) {
    return { ok: false, error: "Format tanggal kedaluwarsa tidak valid." };
  }
  if (ts <= Date.now()) {
    return { ok: false, error: "Tanggal kedaluwarsa harus di masa depan." };
  }
  return { ok: true, value: new Date(ts).toISOString() };
}

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      const canCustomizeAcl = hasPermission(user, "api.tokens.permission");
      const rolesDb = await loadRolesDb();
      const entries = rolesDb.permissionEntries || [];
      const all = entries.length > 0 ? entries.map((e) => e.id) : getAllPermissionsList(rolesDb);
      const availableAcls = canCustomizeAcl
        ? user.role === "admin"
          ? all
          : entries.length > 0
            ? entries.filter((e) => hasPermission(user, e.canonicalId || e.id)).map((e) => e.id)
            : all.filter((p) => hasPermission(user, p))
        : [];
      return NextResponse.json({
        tokens: await listUserApiTokens(user.username),
        availableAcls,
        canManage: hasPermission(user, "api.tokens.update"),
        canCreate: hasPermission(user, "api.tokens.create"),
        canEdit: hasPermission(user, "api.tokens.update"),
        canDelete: hasPermission(user, "api.tokens.delete"),
        canCustomizeAcl,
        canTailoredCv: hasPermission(user, "api.tailored_cv.execute"),
      });
    },
    "api.tokens.read",
  );
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const name = String(body.name || "").trim();
      if (!name) {
        return NextResponse.json({ error: "Nama token wajib diisi." }, { status: 400 });
      }
      const exp = parseExpiresAt(body.expiresAt);
      if (!exp.ok) {
        return NextResponse.json({ error: exp.error }, { status: 400 });
      }
      const canCustomizeAcl = hasPermission(user, "api.tokens.permission");
      let acls: string[];
      if (canCustomizeAcl) {
        acls = await resolveAllowedAcls(user, body.acls);
        if (acls.length === 0) {
          return NextResponse.json({ error: "Pilih minimal 1 ACL yang diizinkan untuk token ini." }, { status: 400 });
        }
      } else {
        if (body.acls !== undefined) {
          return NextResponse.json({ error: "Akses ditolak (butuh izin: api.tokens.permission)." }, { status: 403 });
        }
        acls = resolveDefaultTokenAcls(user);
      }
      const created = await createApiToken({
        username: user.username,
        name,
        acls,
        expiresAt: exp.value,
      });
      return NextResponse.json(created, { status: 201 });
    },
    "api.tokens.create",
  );
}

export async function PATCH(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const id = String(body.id || "").trim();
      if (!id) {
        return NextResponse.json({ error: "ID token wajib diisi." }, { status: 400 });
      }
      if (body.regenerate === true) {
        const rotated = await regenerateUserApiToken(user.username, id);
        if (!rotated) {
          return NextResponse.json({ error: "Token tidak ditemukan." }, { status: 404 });
        }
        return NextResponse.json(rotated);
      }
      const patch: { name?: string; acls?: string[]; expiresAt?: string | null; active?: boolean } = {};
      if (typeof body.name === "string" && body.name.trim()) {
        patch.name = body.name.trim();
      }
      if (body.acls !== undefined) {
        if (!hasPermission(user, "api.tokens.permission")) {
          return NextResponse.json({ error: "Akses ditolak (butuh izin: api.tokens.permission)." }, { status: 403 });
        }
        if (!Array.isArray(body.acls)) {
          return NextResponse.json({ error: "Format ACL tidak valid." }, { status: 400 });
        }
        const acls = await resolveAllowedAcls(user, body.acls);
        if (acls.length === 0) {
          return NextResponse.json({ error: "Pilih minimal 1 ACL yang diizinkan." }, { status: 400 });
        }
        patch.acls = acls;
      }
      if (body.expiresAt !== undefined) {
        const exp = parseExpiresAt(body.expiresAt);
        if (!exp.ok) return NextResponse.json({ error: exp.error }, { status: 400 });
        patch.expiresAt = exp.value;
      }
      if (typeof body.active === "boolean") {
        patch.active = body.active;
      }
      const updated = await updateUserApiToken(user.username, id, patch);
      if (!updated) {
        return NextResponse.json({ error: "Token tidak ditemukan." }, { status: 404 });
      }
      return NextResponse.json({ token: updated });
    },
    "api.tokens.update",
  );
}

export async function DELETE(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      let id = req.nextUrl.searchParams.get("id")?.trim() || "";
      if (!id) {
        try {
          const body = await req.json();
          id = String(body?.id || "").trim();
        } catch {
        }
      }
      if (!id) {
        return NextResponse.json({ error: "ID token wajib diisi." }, { status: 400 });
      }
      const deleted = await deleteUserApiToken(user.username, id);
      if (!deleted) {
        return NextResponse.json({ error: "Token tidak ditemukan." }, { status: 404 });
      }
      return NextResponse.json({ ok: true });
    },
    "api.tokens.delete",
  );
}
