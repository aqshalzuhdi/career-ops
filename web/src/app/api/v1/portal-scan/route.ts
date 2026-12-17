import { NextResponse, type NextRequest } from "next/server";
import {
  extractCommonV1Options,
  extractJsonObject,
  handleV1Execution,
  parseJsonBody,
  resolveV1AiEnv,
  runV1AiPrompt,
  V1_MAX_INPUT,
} from "@/lib/public-api-v1";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function buildPortalScanPrompt(sources: unknown, keywords: string[], location?: string, language?: string): string {
  const langRule = language ? `Write summaries in "${language}".` : "Use English or Indonesian matching the input.";
  return `Analyze and filter the provided job portal targets/listings against the requested role keywords and location.
Do NOT invent fake URLs or companies not supported by the input. ${langRule}

Return ONLY valid JSON with this exact shape:
{
  "summary": "Brief scan summary",
  "offers": [
    { "title": "Role title", "company": "Company", "url": "URL if provided", "location": "Location", "matchReason": "Why it matches" }
  ]
}

KEYWORDS: ${JSON.stringify(keywords)}
${location ? `LOCATION FILTER: ${location}\n` : ""}
PORTAL INPUT:
"""
${JSON.stringify(sources, null, 2)}
"""`;
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      const parsedBody = await parseJsonBody(req);
      if (!parsedBody.ok) return parsedBody.response;
      const body = parsedBody.body;

      const rawKeywords = body.keywords ?? body.roles;
      const keywords = Array.isArray(rawKeywords)
        ? rawKeywords.map((k) => String(k).trim()).filter(Boolean)
        : typeof rawKeywords === "string"
          ? rawKeywords.split(",").map((k) => k.trim()).filter(Boolean)
          : [];
      const sources = body.portals ?? body.sources ?? body.listings ?? body.rawText;
      if (keywords.length === 0 && !sources) {
        return NextResponse.json({ error: "Isi minimal keywords/roles atau portals/sources." }, { status: 400 });
      }
      const location = typeof body.location === "string" && body.location.trim() ? body.location.trim() : undefined;
      if (JSON.stringify(sources || "").length + keywords.join(" ").length > V1_MAX_INPUT) {
        return NextResponse.json({ error: "Ukuran input terlalu besar." }, { status: 413 });
      }

      const opts = extractCommonV1Options(body);
      if (!opts.ok) return opts.response;
      const aiEnv = await resolveV1AiEnv(user, body);
      if (!aiEnv.ok) return aiEnv.response;

      return handleV1Execution({
        username: user.username,
        jobType: "portal_scan",
        requestId: opts.requestId,
        slot: "portal_scan",
        presetId: opts.presetId,
        promptId: opts.promptId,
        runAsync: opts.runAsync,
        callbackUrl: opts.callbackUrl,
        callbackToken: opts.callbackToken,
        model: aiEnv.aiModel,
        modelScope: aiEnv.modelScope,
        queuePayload: {
          keywords,
          sources: sources ?? null,
          location: location || null,
          language: opts.language || null,
          aiProvider: aiEnv.aiProvider || null,
          aiModel: aiEnv.aiModel || null,
          presetId: opts.presetId || null,
          promptId: opts.promptId || null,
        },
        executor: async () => {
          const res = await runV1AiPrompt({
            username: user.username,
            slot: "portal_scan",
            rawPrompt: buildPortalScanPrompt(sources ?? [], keywords, location, opts.language),
            untrustedText: JSON.stringify(sources ?? keywords),
            variables: { keywords: keywords.join(", "), location: location || "" },
            childEnv: aiEnv.childEnv,
            aiProvider: aiEnv.aiProvider,
            aiModel: aiEnv.aiModel,
            presetId: opts.presetId,
            promptId: opts.promptId,
          });
          const obj = extractJsonObject(res.text) || {};
          return {
            summary: typeof obj.summary === "string" ? obj.summary : "",
            offers: Array.isArray(obj.offers) ? obj.offers : [],
            usage: res.usage,
            pipelineMeta: res.pipelineMeta,
          };
        },
      });
    },
    "api.portal_scan.execute",
  );
}
