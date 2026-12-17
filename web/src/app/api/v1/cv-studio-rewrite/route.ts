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

function buildRewritePrompt(bullet: string, instruction: string, cvText?: string, jd?: string, language?: string): string {
  const langRule = language ? `Write the rewritten bullet and rationale in "${language}".` : "Keep the language of the original bullet.";
  return `Rewrite the supplied CV bullet strictly according to the user's instruction without inventing metrics or facts.
Use "--" instead of em dashes. ${langRule}

Return ONLY valid JSON with this exact shape:
{
  "rewrittenBullet": "Improved bullet text",
  "rationale": "Brief explanation of what changed"
}

ORIGINAL BULLET:
"""
${bullet}
"""

INSTRUCTION:
"""
${instruction}
"""
${cvText ? `\nREFERENCE CV CONTEXT:\n"""\n${cvText}\n"""` : ""}
${jd ? `\nJOB DESCRIPTION CONTEXT:\n"""\n${jd}\n"""` : ""}`;
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      const parsedBody = await parseJsonBody(req);
      if (!parsedBody.ok) return parsedBody.response;
      const body = parsedBody.body;

      const bullet = String(body.bullet || body.originalBullet || "").trim();
      const instruction = String(body.instruction || "").trim();
      if (!bullet) return NextResponse.json({ error: "Field bullet wajib diisi." }, { status: 400 });
      if (!instruction) return NextResponse.json({ error: "Field instruction wajib diisi." }, { status: 400 });

      const parsedCv = await parseOptionalReferenceCv(body);
      if (!parsedCv.ok) return parsedCv.response;
      const jobDescription = String(body.jobDescription || body.job_description || "").trim();
      const totalLen = bullet.length + instruction.length + (parsedCv.cv?.text.length || 0) + jobDescription.length;
      if (totalLen > V1_MAX_INPUT) {
        return NextResponse.json({ error: "Ukuran input terlalu besar." }, { status: 413 });
      }

      const opts = extractCommonV1Options(body);
      if (!opts.ok) return opts.response;
      const aiEnv = await resolveV1AiEnv(user, body);
      if (!aiEnv.ok) return aiEnv.response;

      return handleV1Execution({
        username: user.username,
        jobType: "cv_studio_rewrite",
        requestId: opts.requestId,
        slot: "cv_rewrite",
        presetId: opts.presetId,
        promptId: opts.promptId,
        runAsync: opts.runAsync,
        callbackUrl: opts.callbackUrl,
        callbackToken: opts.callbackToken,
        referenceFormat: parsedCv.cv?.format || null,
        model: aiEnv.aiModel,
        modelScope: aiEnv.modelScope,
        queuePayload: {
          bullet,
          instruction,
          referenceCv: parsedCv.cv?.text || null,
          referenceFormat: parsedCv.cv?.format || null,
          jobDescription: jobDescription || null,
          language: opts.language || null,
          aiProvider: aiEnv.aiProvider || null,
          aiModel: aiEnv.aiModel || null,
          presetId: opts.presetId || null,
          promptId: opts.promptId || null,
        },
        executor: async () => {
          const res = await runV1AiPrompt({
            username: user.username,
            slot: "cv_rewrite",
            rawPrompt: buildRewritePrompt(bullet, instruction, parsedCv.cv?.text, jobDescription || undefined, opts.language),
            untrustedText: `${bullet}\n${instruction}`,
            variables: { bullet, instruction, cv_content: parsedCv.cv?.text || "", job_description: jobDescription },
            childEnv: aiEnv.childEnv,
            aiProvider: aiEnv.aiProvider,
            aiModel: aiEnv.aiModel,
            presetId: opts.presetId,
            promptId: opts.promptId,
          });
          const obj = extractJsonObject(res.text) || {};
          return {
            ...(parsedCv.cv ? { referenceCv: { format: parsedCv.cv.format, links: parsedCv.cv.links } } : {}),
            originalBullet: bullet,
            instruction,
            rewrittenBullet: typeof obj.rewrittenBullet === "string" ? obj.rewrittenBullet : res.text.trim(),
            rationale: typeof obj.rationale === "string" ? obj.rationale : "",
            usage: res.usage,
            pipelineMeta: res.pipelineMeta,
          };
        },
      });
    },
    "api.cv_studio_rewrite.execute",
  );
}
