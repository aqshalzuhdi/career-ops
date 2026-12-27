import { withApiAuth } from "@/lib/user-context";
import { NextRequest } from "next/server";
import { addOffersToPipeline } from "@/lib/core/pipeline";
import { appendTrafficLog, type AuthenticatedUser } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import type { DiscoveredOffer } from "@/lib/explore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _POSTImpl(req: NextRequest, user: AuthenticatedUser | null) {
  const startedAt = Date.now();
  const owner = user?.username || req.headers.get("x-career-ops-user")?.trim() || "default";
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "-";
  let offers: DiscoveredOffer[] = [];
  try {
    const body = (await req.json()) as { offers?: DiscoveredOffer[] };
    offers = Array.isArray(body.offers) ? body.offers : [];
  } catch (err) {
    await recordErrorLog({
      username: owner,
      ip,
      source: "explore-add-api",
      method: "POST",
      path: "/api/explore/add",
      status: 400,
      error: err,
    });
    return Response.json({ added: 0, error: "bad request" }, { status: 400 });
  }
  if (offers.length === 0) return Response.json({ added: 0 });

  try {
    const result = await addOffersToPipeline(offers);
    await appendTrafficLog({
      username: owner,
      ip,
      category: "explore",
      method: "POST",
      path: "/api/explore/add",
      status: 200,
      detail: `offers=${offers.length} added=${result.added}`,
      durationMs: Date.now() - startedAt,
    });
    return Response.json(result);
  } catch (err) {
    await recordErrorLog({
      username: owner,
      ip,
      source: "explore-add-api",
      method: "POST",
      path: "/api/explore/add",
      status: 500,
      error: err,
    });
    return Response.json({ added: 0, error: err instanceof Error ? err.message : "failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (user) => _POSTImpl(req as any, user));
}
