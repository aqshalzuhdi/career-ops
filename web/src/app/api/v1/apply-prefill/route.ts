import { NextResponse, type NextRequest } from "next/server";
import {
  extractCommonV1Options,
  extractJsonObject,
  handleV1Execution,
  parseJsonBody,
  parseRequiredReferenceCv,
  resolveV1AiEnv,
  runV1AiPrompt,
  V1_MAX_INPUT,
} from "@/lib/public-api-v1";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function buildPrefillPrompt(cvText: string, fields: unknown, jd?: string, language?: string): string {
  const langRule = language ? `Write generated values in "${language}" where appropriate.` : "";
  return `Map the candidate's facts from the CV into the requested application form fields.
INVENT NOTHING. Leave any unsupported field in unmatchedFields. ${langRule}

Return ONLY valid JSON with this exact shape:
{
  "fieldValues": [
    { "name": "field_name_or_label", "value": "exact grounded value", "confidence": "high" }
  ],
  "unmatchedFields": ["field_name_with_no_fact_in_cv"]
}

FORM FIELDS:
"""
${JSON.stringify(fields, null, 2)}
"""

REFERENCE CV:
"""
${cvText}
"""
${jd ? `\nJOB DESCRIPTION:\n"""\n${jd}\n"""` : ""}`;
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      const parsedBody = await parseJsonBody(req);
      if (!parsedBody.ok) return parsedBody.response;
      const body = parsedBody.body;

      const parsedCv = await parseRequiredReferenceCv(body);
      if (!parsedCv.ok) return parsedCv.response;
      const fields = body.fields ?? body.formFields ?? body.form_fields;
      if (!fields || (Array.isArray(fields) && fields.length === 0)) {
        return NextResponse.json({ error: "Field fields (array/object daftar input form) wajib diisi." }, { status: 400 });
      }
      const jobDescription = String(body.jobDescription || body.job_description || "").trim();
      if (parsedCv.cv.text.length + JSON.stringify(fields).length + jobDescription.length > V1_MAX_INPUT) {
        return NextResponse.json({ error: "Ukuran input terlalu besar." }, { status: 413 });
      }

      const opts = extractCommonV1Options(body);
      if (!opts.ok) return opts.response;
      const aiEnv = await resolveV1AiEnv(user, body);
      if (!aiEnv.ok) return aiEnv.response;

      return handleV1Execution({
        username: user.username,
        jobType: "apply_prefill",
        requestId: opts.requestId,
        slot: "apply_prefill",
        presetId: opts.presetId,
        promptId: opts.promptId,
        runAsync: opts.runAsync,
        callbackUrl: opts.callbackUrl,
        callbackToken: opts.callbackToken,
        referenceFormat: parsedCv.cv.format,
        model: aiEnv.aiModel,
        modelScope: aiEnv.modelScope,
        queuePayload: {
          referenceCv: parsedCv.cv.text,
          referenceFormat: parsedCv.cv.format,
          fields,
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
            slot: "apply_prefill",
            rawPrompt: buildPrefillPrompt(parsedCv.cv.text, fields, jobDescription || undefined, opts.language),
            untrustedText: `${parsedCv.cv.text}\n${JSON.stringify(fields)}`,
            variables: { cv_content: parsedCv.cv.text, fields: JSON.stringify(fields), job_description: jobDescription },
            childEnv: aiEnv.childEnv,
            aiProvider: aiEnv.aiProvider,
            aiModel: aiEnv.aiModel,
            presetId: opts.presetId,
            promptId: opts.promptId,
          });
          const obj = extractJsonObject(res.text) || {};
          return {
            referenceCv: { format: parsedCv.cv.format, links: parsedCv.cv.links },
            fieldValues: Array.isArray(obj.fieldValues) ? obj.fieldValues : [],
            unmatchedFields: Array.isArray(obj.unmatchedFields) ? obj.unmatchedFields.map((x) => String(x)) : [],
            usage: res.usage,
            pipelineMeta: res.pipelineMeta,
          };
        },
      });
    },
    "api.apply_prefill.execute",
  );
}
