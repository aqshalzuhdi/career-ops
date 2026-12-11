import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { openSession } from "@/lib/apply/session";
import { resolveSessionCv } from "@/lib/apply/cv";
import { cliSubstitutionNotice, resolveCliOrFallback } from "@/lib/clis";
import { blockedApplyUrlResponse, isUnsafeApplyUrlError, APPLY_URL_BLOCKED_MESSAGE } from "@/lib/apply/url-guard.mjs";
import { unsupportedInAppAts, unsupportedSessionJson } from "@/lib/apply/unsupported-ats.mjs";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function _POSTImpl(req: Request) {
  const body = await readJsonObject<{ url?: string; cliId?: string; agent?: boolean; _noApplyBtn?: boolean; n?: string | number; company?: string }>(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });
  const url = (body.url ?? "").trim();
  const blocked = await blockedApplyUrlResponse(url);
  if (blocked) return Response.json({ error: blocked.error }, { status: blocked.status });

  const resolved = body.cliId ? resolveCliOrFallback(body.cliId) : null;
  const cliId = resolved?.spec.id ?? body.cliId;
  const substitution = resolved ? cliSubstitutionNotice(resolved) : null;
  try {
    const refused = await unsupportedInAppAts(url);
    if (refused) return Response.json(unsupportedSessionJson(refused, body.n));
    const session = await openSession(url, cliId, body.agent, body._noApplyBtn);
    if ("unsupported" in session) return Response.json(unsupportedSessionJson(session.unsupported, body.n, true));
    if (substitution) session.issues.push({ level: "info", code: "cli-substituted", message: substitution });
    const application = body.n != null && String(body.n).trim() ? String(body.n) : undefined;
    const company = typeof body.company === "string" ? body.company : undefined;
    let cvAttached = false;
    try {
      cvAttached = !!(await resolveSessionCv({ company, application, title: session.title }));
    } catch {

      cvAttached = false;
    }
    return Response.json({ ...session, cvAttached });
  } catch (e) {
    if (isUnsafeApplyUrlError(e)) {
      return Response.json({ error: APPLY_URL_BLOCKED_MESSAGE }, { status: 400 });
    }
    return Response.json({ error: e instanceof Error ? e.message.slice(0, 200) : "could not open the form" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
