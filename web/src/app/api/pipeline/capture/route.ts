import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { capturePosting } from "@/lib/core/capture";
import { MAX_CAPTURE_TEXT_BYTES, parseCaptureRequest } from "@/lib/core/capture-request.mjs";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES =6 * MAX_CAPTURE_TEXT_BYTES + 64 * 1024;

async function _POSTImpl(req: Request) {
  const body = await readJsonObject(req, { maxBytes: MAX_BODY_BYTES });
  if (!body) return Response.json({ ok: false, error: "bad request" }, { status: 400 });
  const parsed = parseCaptureRequest(body);
  if ("error" in parsed) return Response.json({ ok: false, error: parsed.error }, { status: 400 });

  const result = await capturePosting(parsed.input);
  if (!result.ok) return Response.json(result, { status: result.invalid ? 400 : 500 });
  return Response.json(result);
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
