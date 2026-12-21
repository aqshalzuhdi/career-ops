import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import {
  isValidPlaygroundSlot,
  loadPlaygroundPolicy,
  savePlaygroundPolicy,
} from "@/lib/prompt-playground";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(req, async (actor) => {
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(actor, "admin.playground.read")) {
      return NextResponse.json({ error: "Akses ditolak: butuh admin.playground.read" }, { status: 403 });
    }
    const policy = await loadPlaygroundPolicy();
    return NextResponse.json({
      policy,
      capabilities: {
        update: hasPermission(actor, "admin.playground.update"),
        execute: hasPermission(actor, "admin.playground.execute"),
      },
    });
  });
}

export async function PUT(req: NextRequest) {
  return withApiAuth(req, async (actor) => {
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(actor, "admin.playground.update")) {
      return NextResponse.json({ error: "Akses ditolak: butuh admin.playground.update" }, { status: 403 });
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const allowedSlots = Array.isArray(body.allowedSlots)
      ? body.allowedSlots.filter(isValidPlaygroundSlot)
      : undefined;
    const allowedModels = Array.isArray(body.allowedModels)
      ? body.allowedModels.map((m) => String(m || "").trim()).filter(Boolean)
      : typeof body.allowedModels === "string"
        ? body.allowedModels.split(/[\n,]+/).map((m) => m.trim()).filter(Boolean)
        : undefined;

    const saved = await savePlaygroundPolicy(
      {
        allowedSlots,
        allowedModels,
        maxTokensCap: typeof body.maxTokensCap === "number" ? body.maxTokensCap : undefined,
        maxTemp: typeof body.maxTemp === "number" ? body.maxTemp : undefined,
        dailyRunQuota: typeof body.dailyRunQuota === "number" ? body.dailyRunQuota : undefined,
        allowSystemPromptEdit: typeof body.allowSystemPromptEdit === "boolean" ? body.allowSystemPromptEdit : undefined,
        requireGuardrails: typeof body.requireGuardrails === "boolean" ? body.requireGuardrails : undefined,
      },
      actor.username,
    );

    return NextResponse.json({ policy: saved });
  });
}
