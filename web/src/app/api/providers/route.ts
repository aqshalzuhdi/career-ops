import { NextResponse, type NextRequest } from "next/server";
import { loadMasterConfig } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import {
  loadUserCustomProviders,
  normalizeProviderEntry,
  removeUserCustomProvider,
  resolveEffectiveProviders,
  upsertUserCustomProvider,
} from "@/lib/user-ai-models";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (user) => {
    const cfg = await loadMasterConfig();
    const adminProviders = (cfg.aiProviders || []).filter((p) => p.status === "active");
    const personalProviders = user ? loadUserCustomProviders(user.username) : [];
    const effectiveProviders = resolveEffectiveProviders(user?.username);
    return NextResponse.json({
      adminProviders,
      personalProviders,
      effectiveProviders,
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
      const personalProviders = upsertUserCustomProvider(user.username, { ...entry, isBuiltIn: false });
      const effectiveProviders = resolveEffectiveProviders(user.username);
      return NextResponse.json({ ok: true, personalProviders, effectiveProviders });
    },
    "tab_setup",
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
      const personalProviders = removeUserCustomProvider(user.username, id);
      const effectiveProviders = resolveEffectiveProviders(user.username);
      return NextResponse.json({ ok: true, personalProviders, effectiveProviders });
    },
    "tab_setup",
  );
}
