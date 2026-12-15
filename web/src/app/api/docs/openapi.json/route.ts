import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { buildOpenApiSpec } from "@/lib/openapi-spec";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    (user) => {
      if (user && !hasPermission(user, "api.docs.read") && !hasPermission(user, "admin.api_docs.read")) {
        return NextResponse.json(
          { error: "Akses ditolak (butuh izin: api.docs.read atau admin.api_docs.read)." },
          { status: 403 },
        );
      }
      const proto = req.headers.get("x-forwarded-proto") || "https";
      const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
      const origin = host ? `${proto}://${host}` : "";
      return NextResponse.json(buildOpenApiSpec(origin, user));
    },
    null,
  );
}
