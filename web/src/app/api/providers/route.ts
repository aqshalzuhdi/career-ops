import { NextResponse, type NextRequest } from "next/server";
import { hasPermission, loadMasterConfig } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import {
  loadUserCustomProvidersAsync,
  normalizeProviderEntry,
  removeUserCustomProviderAsync,
  resolveEffectiveProvidersAsync,
  upsertUserCustomProviderAsync,
} from "@/lib/user-ai-models";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    const cfg = await loadMasterConfig();
    const adminProviders = (cfg.aiProviders || []).filter((p) => p.status === "active");
    const personalProviders = user ? await loadUserCustomProvidersAsync(user.username) : [];
    const effectiveProviders = await resolveEffectiveProvidersAsync(user?.username);
    return NextResponse.json({
      adminProviders,
      personalProviders,
      effectiveProviders,
      capabilities: {
        read: hasPermission(user, "setup.providers.read"),
        create: hasPermission(user, "setup.providers.create"),
        delete: hasPermission(user, "setup.providers.delete"),
        testQuota: hasPermission(user, "setup.providers.test_quota"),
      },
    });
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) {
        return NextResponse.json({ error: "Provider pribadi membutuhkan akun login." }, { status: 400 });
      }
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const entry = normalizeProviderEntry(body);
      if (!entry) {
        return NextResponse.json({ error: "ID/Nama dan Base URL provider wajib diisi." }, { status: 400 });
      }
      const personalProviders = await upsertUserCustomProviderAsync(user.username, { ...entry, isBuiltIn: false });
      const effectiveProviders = await resolveEffectiveProvidersAsync(user.username);
      return NextResponse.json({ ok: true, personalProviders, effectiveProviders });
    },
    "setup.providers.create",
  );
}

export async function DELETE(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) {
        return NextResponse.json({ error: "Provider pribadi membutuhkan akun login." }, { status: 400 });
      }
      const id = req.nextUrl.searchParams.get("id")?.trim().toLowerCase() || "";
      if (!id) {
        return NextResponse.json({ error: "Parameter id wajib diisi." }, { status: 400 });
      }
      const personalProviders = await removeUserCustomProviderAsync(user.username, id);
      const effectiveProviders = await resolveEffectiveProvidersAsync(user.username);
      return NextResponse.json({ ok: true, personalProviders, effectiveProviders });
    },
    "setup.providers.delete",
  );
}
