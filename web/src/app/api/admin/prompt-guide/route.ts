import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import {
  deletePromptGuideItem,
  loadPromptGuideItems,
  savePromptGuideItem,
  type PromptGuideItemType,
  type PromptGuidePresetMeta,
} from "@/lib/prompt-guide";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizeMeta(raw: unknown): PromptGuidePresetMeta | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  return {
    name: String(r.name || "").trim(),
    temp: String(r.temp || "").trim(),
    humanize: String(r.humanize || "").trim(),
    desc: String(r.desc || "").trim(),
    bestFor: String(r.bestFor || "").trim(),
  };
}

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "admin.prompt_guide.read")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: admin.prompt_guide.read)." }, { status: 403 });
      }
      const { items, source } = await loadPromptGuideItems({ includeUnpublished: true, forceRefresh: true });
      return NextResponse.json({
        items,
        source,
        permissions: {
          create: hasPermission(user, "admin.prompt_guide.create"),
          update: hasPermission(user, "admin.prompt_guide.update"),
          delete: hasPermission(user, "admin.prompt_guide.delete"),
        },
      });
    },
    "admin.prompt_guide.read",
  );
}

async function handleUpsert(req: NextRequest, isCreate: boolean) {
  const requiredPerm = isCreate ? "admin.prompt_guide.create" : "admin.prompt_guide.update";
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, requiredPerm)) {
        return NextResponse.json({ error: `Akses ditolak (butuh izin: ${requiredPerm}).` }, { status: 403 });
      }
      let body: Record<string, unknown> = {};
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }

      const id = body.id ? String(body.id).trim() : undefined;
      if (!isCreate && !id) {
        return NextResponse.json({ error: "Parameter id wajib diisi untuk update." }, { status: 400 });
      }

      const tabKey = String(body.tabKey || "").trim();
      const tabLabel = String(body.tabLabel || tabKey).trim();
      const itemType: PromptGuideItemType = body.itemType === "table_row" ? "table_row" : "card";
      const meta = itemType === "table_row" ? normalizeMeta(body.meta) : null;
      const title = String(body.title || meta?.name || "").trim();

      if (!tabKey) {
        return NextResponse.json({ error: "tabKey wajib diisi." }, { status: 400 });
      }
      if (!title) {
        return NextResponse.json({ error: "Judul item wajib diisi." }, { status: 400 });
      }
      if (itemType === "table_row" && (!meta || !meta.name)) {
        return NextResponse.json({ error: "Field Nama Preset wajib diisi untuk item bertipe table_row." }, { status: 400 });
      }

      try {
        const saved = await savePromptGuideItem(
          {
            id: isCreate ? undefined : id,
            tabKey,
            tabLabel,
            itemType,
            title,
            contentMd: itemType === "card" ? String(body.contentMd || "") : "",
            meta,
            sortOrder: Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 0,
            isPublished: typeof body.isPublished === "boolean" ? body.isPublished : true,
          },
          user.username,
        );
        await appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: isCreate ? "POST" : "PATCH",
          path: "/api/admin/prompt-guide",
          status: isCreate ? 201 : 200,
          detail: `${isCreate ? "Create" : "Update"} prompt guide ${saved.id} (${saved.tabKey}, published=${saved.isPublished})`,
        }).catch(() => {});
        return NextResponse.json({ ok: true, item: saved }, { status: isCreate ? 201 : 200 });
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "Gagal menyimpan item Prompt Guide." },
          { status: 500 },
        );
      }
    },
    requiredPerm,
  );
}

export async function POST(req: NextRequest) {
  return handleUpsert(req, true);
}

export async function PATCH(req: NextRequest) {
  return handleUpsert(req, false);
}

export async function PUT(req: NextRequest) {
  return handleUpsert(req, false);
}

export async function DELETE(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "admin.prompt_guide.delete")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: admin.prompt_guide.delete)." }, { status: 403 });
      }
      let id = req.nextUrl.searchParams.get("id")?.trim() || "";
      if (!id) {
        try {
          const body = (await req.json()) as Record<string, unknown>;
          id = String(body.id || "").trim();
        } catch {
          id = "";
        }
      }
      if (!id) {
        return NextResponse.json({ error: "Parameter id wajib diisi." }, { status: 400 });
      }
      try {
        const deleted = await deletePromptGuideItem(id);
        if (!deleted) {
          return NextResponse.json({ error: "Item Prompt Guide tidak ditemukan." }, { status: 404 });
        }
        await appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "DELETE",
          path: "/api/admin/prompt-guide",
          status: 200,
          detail: `Delete prompt guide ${id}`,
        }).catch(() => {});
        return NextResponse.json({ ok: true, deletedId: id });
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "Gagal menghapus item Prompt Guide." },
          { status: 500 },
        );
      }
    },
    "admin.prompt_guide.delete",
  );
}
