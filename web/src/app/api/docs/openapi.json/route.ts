import { NextResponse, type NextRequest } from "next/server";
import { buildOpenApiSpec } from "@/lib/openapi-spec";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    (user) => {
      const proto = req.headers.get("x-forwarded-proto") || "https";
      const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
      const origin = host ? `${proto}://${host}` : "";
      return NextResponse.json(buildOpenApiSpec(origin, user));
    },
    "api.docs.read",
  );
}
