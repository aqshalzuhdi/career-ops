import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog } from "@/lib/auth-rbac";
import {
  getLogSanitizerConfig,
  normalizeLogSanitizerConfig,
  previewSanitizer,
  saveLogSanitizerConfig,
} from "@/lib/log-sanitizer";
import { getClientIpFromRequest, withApiAuth } from "@/lib/user-context";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    async () => {
      const config = await getLogSanitizerConfig(true);
      return NextResponse.json({ config });
    },
    "admin.errors_sanitize.read",
  );
}

export async function PUT(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
      }
      const actor = user?.username || "admin";
      const config = await saveLogSanitizerConfig(body, actor);
      await appendTrafficLog({
        username: actor,
        category: "ADMIN",
        ip: getClientIpFromRequest(req),
        method: "PUT",
        path: "/api/admin/log-sanitizer",
        status: 200,
        detail: `rules=${config.rules.length}, enabled=${config.enabled}`,
      }).catch(() => undefined);
      return NextResponse.json({ ok: true, config });
    },
    "admin.errors_sanitize.update",
  );
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async () => {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return NextResponse.json({ error: "Payload tidak valid." }, { status: 400 });
      }
      const sample = String((body as { sample?: unknown }).sample || "");
      const candidate = (body as { config?: unknown }).config;
      const cfg = candidate ? normalizeLogSanitizerConfig(candidate) : await getLogSanitizerConfig(true);
      const result = previewSanitizer(sample, cfg);
      return NextResponse.json(result);
    },
    "admin.errors_sanitize.read",
  );
}
