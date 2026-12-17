import { NextResponse, type NextRequest } from "next/server";
import {
  extractCommonV1Options,
  extractJsonObject,
  handleV1Execution,
  parseJsonBody,
  parseOptionalReferenceCv,
  resolveV1AiEnv,
  runV1AiPrompt,
  V1_MAX_INPUT,
} from "@/lib/public-api-v1";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function buildExplorePrompt(query: string, location?: string, cvText?: string, language?: string): string {
  const langRule = language ? `Write summaries and reasons in "${language}".` : "Match the query language.";
  return `Suggest concrete target roles, companies, and search queries matching the user's career exploration request (and CV if provided).
Do NOT invent fake live job URLs. ${langRule}

Return ONLY valid JSON with this exact shape:
{
  "summary": "Brief strategic summary",
  "recommendations": [
    { "role": "Target Role Title", "keywords": ["kw1", "kw2"], "reason": "Why it fits", "searchQuery": "Boolean or portal query" }
  ]
}

QUERY: ${query}
${location ? `PREFERRED LOCATION: ${location}\n` : ""}
${cvText ? `REFERENCE CV:\n"""\n${cvText}\n"""` : ""}`;
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      const parsedBody = await parseJsonBody(req);
      if (!parsedBody.ok) return parsedBody.response;
      const body = parsedBody.body;

      const query = String(body.query || "").trim();
      if (!query) return NextResponse.json({ error: "Field query wajib diisi." }, { status: 400 });

      const parsedCv = await parseOptionalReferenceCv(body);
      if (!parsedCv.ok) return parsedCv.response;
      const location = typeof body.location === "string" && body.location.trim() ? body.location.trim() : undefined;
      if (query.length + (parsedCv.cv?.text.length || 0) > V1_MAX_INPUT) {
        return NextResponse.json({ error: "Ukuran input terlalu besar." }, { status: 413 });
      }

      const opts = extractCommonV1Options(body);
      if (!opts.ok) return opts.response;
      const aiEnv = await resolveV1AiEnv(user, body);
      if (!aiEnv.ok) return aiEnv.response;

      return handleV1Execution({
        username: user.username,
        jobType: "explore",
        requestId: opts.requestId,
        slot: "explore_discover",
        presetId: opts.presetId,
        promptId: opts.promptId,
        runAsync: opts.runAsync,
        callbackUrl: opts.callbackUrl,
        callbackToken: opts.callbackToken,
        referenceFormat: parsedCv.cv?.format || null,
        model: aiEnv.aiModel,
        modelScope: aiEnv.modelScope,
        queuePayload: {
          query,
          location: location || null,
          referenceCv: parsedCv.cv?.text || null,
          language: opts.language || null,
          aiProvider: aiEnv.aiProvider || null,
          aiModel: aiEnv.aiModel || null,
          presetId: opts.presetId || null,
          promptId: opts.promptId || null,
        },
        executor: async () => {
          const res = await runV1AiPrompt({
            username: user.username,
            slot: "explore_discover",
            rawPrompt: buildExplorePrompt(query, location, parsedCv.cv?.text, opts.language),
            untrustedText: `${query}\n${parsedCv.cv?.text || ""}`,
            variables: { query, location: location || "", cv_content: parsedCv.cv?.text || "" },
            childEnv: aiEnv.childEnv,
            aiProvider: aiEnv.aiProvider,
            aiModel: aiEnv.aiModel,
            presetId: opts.presetId,
            promptId: opts.promptId,
          });
          const obj = extractJsonObject(res.text) || {};
          return {
            ...(parsedCv.cv ? { referenceCv: { format: parsedCv.cv.format, links: parsedCv.cv.links } } : {}),
            summary: typeof obj.summary === "string" ? obj.summary : "",
            recommendations: Array.isArray(obj.recommendations) ? obj.recommendations : [],
            usage: res.usage,
            pipelineMeta: res.pipelineMeta,
          };
        },
      });
    },
    "api.explore.execute",
  );
}
