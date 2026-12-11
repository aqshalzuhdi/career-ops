import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { fillSession, handoffSession, getSession, refusedDestination } from "@/lib/apply/session";
import { unsupportedSessionJson } from "@/lib/apply/unsupported-ats.mjs";
import { resolveSessionCv, uploadNameForCv } from "@/lib/apply/cv";
import { handoffDecision } from "@/lib/apply/handoff-gate.mjs";
import { prepareFillAnswers, readApplyProfile } from "@/lib/apply/blank-unknown.mjs";
import { careerOpsRoot } from "@/lib/career-ops";
import type { ApplyField } from "@/lib/apply/extract";
import type { ApplyIssue } from "@/lib/apply/issue";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_BODY_BYTES = 4 * 1024 * 1024;

async function _POSTImpl(req: Request) {
  const body = await readJsonObject<{ sessionId?: string; answers?: Record<string, string>; fields?: ApplyField[]; edited?: string[]; handoff?: boolean; company?: string; application?: string }>(req, { maxBytes: MAX_BODY_BYTES });
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });
  const { sessionId, answers = {}, fields = [], handoff, company, application } = body;
  const edited = Array.isArray(body.edited) ? body.edited.filter((id): id is string => typeof id === "string") : [];
  if (!sessionId) return Response.json({ error: "sessionId required" }, { status: 400 });
  if (company !== undefined && typeof company !== "string") {
    return Response.json({ error: "company must be a string" }, { status: 400 });
  }
  if (application !== undefined && typeof application !== "string") {
    return Response.json({ error: "application must be a string" }, { status: 400 });
  }

  const session = getSession(sessionId);
  const cvPath = (await resolveSessionCv({ company, application, title: session?.title })) ?? undefined;

  try {
    const cvUploadName = cvPath ? uploadNameForCv({ application, title: session?.title }) : undefined;
    const safeAnswers = prepareFillAnswers({
      fields,
      answers,
      profile: readApplyProfile(careerOpsRoot()),
      edited,
    });

    const refused = await refusedDestination(sessionId);
    if (refused) return Response.json(unsupportedSessionJson(refused, application, true));
    const result = await fillSession(sessionId, safeAnswers, fields, cvPath, cvUploadName);
    const unmetLabels = (result.issues ?? []).flatMap((issue) =>
      issue.code === "required-empty" && Array.isArray(issue.labels) ? issue.labels : [],
    );
    const decision = handoffDecision({
      fields,
      answers: safeAnswers,
      cvAttached: !!cvPath,
      steps: result.steps,
      unmetLabels,
    });
    const issues = [...(result.issues ?? [])];
    for (const gap of decision.gaps) {
      if (!issues.some((issue) => issue.message === gap.message)) issues.push(gap as ApplyIssue);
    }
    const handedOff = !!handoff && decision.handoff;
    if (handedOff) await handoffSession(sessionId).catch(() => {});
    return Response.json({ ...result, issues, handedOff, cvAttached: !!cvPath });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message.slice(0, 200) : "fill failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
