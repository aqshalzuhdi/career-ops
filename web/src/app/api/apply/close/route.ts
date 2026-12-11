import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { closeSession } from "@/lib/apply/session";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _POSTImpl(req: Request) {
  const body = await readJsonObject<{ sessionId?: string }>(req);
  if (!body) return Response.json({ ok: false }, { status: 400 });
  if (body.sessionId) await closeSession(body.sessionId).catch(() => {});
  return Response.json({ ok: true });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
