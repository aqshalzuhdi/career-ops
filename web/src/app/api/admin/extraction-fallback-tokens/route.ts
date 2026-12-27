import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import {
  createFallbackToken,
  deleteFallbackToken,
  FallbackTokenValidationError,
  listFallbackTokens,
  updateFallbackToken,
} from "@/lib/extraction-fallback-tokens-store";
import { readJsonObject } from "@/lib/json-body";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "-";
}

function canRead(user: Parameters<typeof hasPermission>[0]): boolean {
  return hasPermission(user, "admin.settings.read") || hasPermission(user, "admin.settings.update");
}

function canWrite(user: Parameters<typeof hasPermission>[0]): boolean {
  return hasPermission(user, "admin.settings.update");
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    if (!user || !canRead(user)) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }
    const started = Date.now();
    try {
      const category = req.nextUrl.searchParams.get("category")?.trim() || undefined;
      const { items, source } = await listFallbackTokens({ activeOnly: false, category });
      await appendTrafficLog({
        username: user.username,
        ip: resolveIp(req),
        category: "admin",
        method: "GET",
        path: "/api/admin/extraction-fallback-tokens",
        status: 200,
        durationMs: Date.now() - started,
        detail: `Listed ${items.length} fallback tokens (${source})`,
      });
      return NextResponse.json({ success: true, items, source });
    } catch (err) {
      await recordErrorLog({
        source: "admin-fallback-tokens",
        username: user.username,
        ip: resolveIp(req),
        method: "GET",
        path: "/api/admin/extraction-fallback-tokens",
        status: 500,
        error: err,
      });
      return NextResponse.json({ success: false, error: "Gagal memuat master fallback tokens." }, { status: 500 });
    }
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    if (!user || !canWrite(user)) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }
    const started = Date.now();
    try {
      const body = await readJsonObject<Record<string, unknown>>(req);
      if (!body) {
        return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
      }
      const normalizedBody = body.tokenValue !== undefined ? { ...body, token: body.tokenValue } : body;
      const item = await createFallbackToken(normalizedBody);
      await appendTrafficLog({
        username: user.username,
        ip: resolveIp(req),
        category: "admin",
        method: "POST",
        path: "/api/admin/extraction-fallback-tokens",
        status: 201,
        durationMs: Date.now() - started,
        detail: `Created fallback token: ${item.token}`,
      });
      return NextResponse.json({ success: true, item }, { status: 201 });
    } catch (err) {
      const status = err instanceof FallbackTokenValidationError ? 400 : 500;
      if (status === 500) {
        await recordErrorLog({
          source: "admin-fallback-tokens",
          username: user.username,
          ip: resolveIp(req),
          method: "POST",
          path: "/api/admin/extraction-fallback-tokens",
          status,
          error: err,
        });
      }
      return NextResponse.json(
        { success: false, error: err instanceof Error ? err.message : "Gagal menyimpan fallback token." },
        { status },
      );
    }
  });
}

export async function PUT(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    if (!user || !canWrite(user)) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }
    const started = Date.now();
    try {
      const body = await readJsonObject<Record<string, unknown>>(req);
      if (!body || typeof body.id !== "string") {
        return NextResponse.json({ success: false, error: "Field id wajib diisi." }, { status: 400 });
      }
      const normalizedBody = body.tokenValue !== undefined ? { ...body, token: body.tokenValue } : body;
      const item = await updateFallbackToken(body.id, normalizedBody);
      await appendTrafficLog({
        username: user.username,
        ip: resolveIp(req),
        category: "admin",
        method: "PUT",
        path: "/api/admin/extraction-fallback-tokens",
        status: 200,
        durationMs: Date.now() - started,
        detail: `Updated fallback token: ${item.token}`,
      });
      return NextResponse.json({ success: true, item });
    } catch (err) {
      const status = err instanceof FallbackTokenValidationError ? 400 : 500;
      if (status === 500) {
        await recordErrorLog({
          source: "admin-fallback-tokens",
          username: user.username,
          ip: resolveIp(req),
          method: "PUT",
          path: "/api/admin/extraction-fallback-tokens",
          status,
          error: err,
        });
      }
      return NextResponse.json(
        { success: false, error: err instanceof Error ? err.message : "Gagal memperbarui fallback token." },
        { status },
      );
    }
  });
}

export async function DELETE(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    if (!user || !canWrite(user)) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }
    const started = Date.now();
    try {
      const id = req.nextUrl.searchParams.get("id")?.trim() || "";
      await deleteFallbackToken(id);
      await appendTrafficLog({
        username: user.username,
        ip: resolveIp(req),
        category: "admin",
        method: "DELETE",
        path: "/api/admin/extraction-fallback-tokens",
        status: 200,
        durationMs: Date.now() - started,
        detail: `Deleted fallback token: ${id}`,
      });
      return NextResponse.json({ success: true });
    } catch (err) {
      const status = err instanceof FallbackTokenValidationError ? 400 : 500;
      if (status === 500) {
        await recordErrorLog({
          source: "admin-fallback-tokens",
          username: user.username,
          ip: resolveIp(req),
          method: "DELETE",
          path: "/api/admin/extraction-fallback-tokens",
          status,
          error: err,
        });
      }
      return NextResponse.json(
        { success: false, error: err instanceof Error ? err.message : "Gagal menghapus fallback token." },
        { status },
      );
    }
  });
}
