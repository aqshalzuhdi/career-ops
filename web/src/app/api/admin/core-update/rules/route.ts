import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import {
  deleteCoreUpdateRule,
  loadCoreUpdateRules,
  normalizeRulePattern,
  upsertCoreUpdateRule,
  type CoreUpdateRuleType,
} from "@/lib/core-update";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "admin.core_update.read")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: admin.core_update.read)." }, { status: 403 });
      }
      const rules = await loadCoreUpdateRules();
      return NextResponse.json({ rules });
    },
    "admin.core_update.read",
  );
}

async function handleUpsert(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "admin.core_update.apply")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: admin.core_update.apply)." }, { status: 403 });
      }
      let body: Record<string, unknown> = {};
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const pattern = normalizeRulePattern(String(body.pattern || ""));
      const rawType = String(body.ruleType || "").trim().toLowerCase();
      if (!pattern) {
        return NextResponse.json({ error: "Path/pattern rule wajib diisi." }, { status: 400 });
      }
      if (rawType !== "blacklist" && rawType !== "whitelist") {
        return NextResponse.json({ error: "ruleType harus 'blacklist' atau 'whitelist'." }, { status: 400 });
      }
      const note = typeof body.note === "string" ? body.note : null;
      try {
        const rule = await upsertCoreUpdateRule(
          pattern,
          rawType as CoreUpdateRuleType,
          note,
          user.username || "admin",
        );
        const rules = await loadCoreUpdateRules();
        return NextResponse.json({ rule, rules });
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "Gagal menyimpan rule." },
          { status: 400 },
        );
      }
    },
    "admin.core_update.apply",
  );
}

export async function POST(req: NextRequest) {
  return handleUpsert(req);
}

export async function PATCH(req: NextRequest) {
  return handleUpsert(req);
}

export async function DELETE(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "admin.core_update.apply")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: admin.core_update.apply)." }, { status: 403 });
      }
      let pattern = normalizeRulePattern(req.nextUrl.searchParams.get("pattern") || "");
      if (!pattern) {
        try {
          const body = (await req.json()) as Record<string, unknown>;
          pattern = normalizeRulePattern(String(body.pattern || ""));
        } catch {
        }
      }
      if (!pattern) {
        return NextResponse.json({ error: "Parameter pattern wajib diisi." }, { status: 400 });
      }
      try {
        const deleted = await deleteCoreUpdateRule(pattern);
        const rules = await loadCoreUpdateRules();
        return NextResponse.json({ deleted, rules });
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "Gagal menghapus rule." },
          { status: 400 },
        );
      }
    },
    "admin.core_update.apply",
  );
}
