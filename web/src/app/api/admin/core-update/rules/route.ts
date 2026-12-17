import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import {
  bulkDeleteCoreUpdateRules,
  bulkUpsertCoreUpdateRules,
  deleteCoreUpdateRule,
  loadCoreUpdateRules,
  MAX_BULK_RULES,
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
      return NextResponse.json({ rules, maxBulkRules: MAX_BULK_RULES });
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

      const rawType = String(body.ruleType || "").trim().toLowerCase();
      if (rawType !== "blacklist" && rawType !== "whitelist") {
        return NextResponse.json({ error: "ruleType harus 'blacklist' atau 'whitelist'." }, { status: 400 });
      }
      const note = typeof body.note === "string" ? body.note : null;
      const actor = user.username || "admin";

      try {
        if (Array.isArray(body.patterns)) {
          const patterns = body.patterns.map((s) => normalizeRulePattern(String(s || ""))).filter(Boolean);
          if (patterns.length === 0) {
            return NextResponse.json({ error: "Pilih minimal 1 path/pattern untuk aksi bulk." }, { status: 400 });
          }
          const updated = await bulkUpsertCoreUpdateRules(patterns, rawType as CoreUpdateRuleType, note, actor);
          const rules = await loadCoreUpdateRules();
          return NextResponse.json({ updatedCount: updated.length, rules });
        }

        const pattern = normalizeRulePattern(String(body.pattern || ""));
        if (!pattern) {
          return NextResponse.json({ error: "Path/pattern rule wajib diisi." }, { status: 400 });
        }
        const rule = await upsertCoreUpdateRule(pattern, rawType as CoreUpdateRuleType, note, actor);
        const rules = await loadCoreUpdateRules();
        return NextResponse.json({ updatedCount: 1, rule, rules });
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
      let patterns: string[] = [];
      if (!pattern) {
        try {
          const body = (await req.json()) as Record<string, unknown>;
          if (Array.isArray(body.patterns)) {
            patterns = body.patterns.map((s) => normalizeRulePattern(String(s || ""))).filter(Boolean);
          } else {
            pattern = normalizeRulePattern(String(body.pattern || ""));
          }
        } catch {
        }
      }

      try {
        if (patterns.length > 0) {
          const deletedCount = await bulkDeleteCoreUpdateRules(patterns);
          const rules = await loadCoreUpdateRules();
          return NextResponse.json({ deleted: deletedCount > 0, deletedCount, rules });
        }
        if (!pattern) {
          return NextResponse.json({ error: "Parameter pattern atau patterns wajib diisi." }, { status: 400 });
        }
        const deleted = await deleteCoreUpdateRule(pattern);
        const rules = await loadCoreUpdateRules();
        return NextResponse.json({ deleted, deletedCount: deleted ? 1 : 0, rules });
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
