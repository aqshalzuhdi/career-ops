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

function normalizeQuestions(raw: unknown): string {
  if (Array.isArray(raw)) {
    return raw.map((q, idx) => `${idx + 1}. ${String(q).trim()}`).filter((s) => s.length > 3).join("\n");
  }
  return String(raw || "").trim();
}

function buildFormAnswersPrompt(cvText: string, jd: string, questions: string, language?: string): string {
  const langRule = language ? `Write all answers in "${language}".` : "Match the language of the questions.";
  return `Answer every job application form question using facts strictly present in the candidate's CV and aligned to the job description.
INVENT NOTHING. Use "--" instead of em dashes.
${langRule}

Return ONLY valid JSON with this exact shape:
{
  "answers": [
    { "question": "Question text", "answer": "Concise grounded answer" }
  ]
}

QUESTIONS:
"""
${questions}
"""

REFERENCE CV:
"""
${cvText}
"""

${jd ? `JOB DESCRIPTION:\n"""\n${jd}\n"""` : ""}`;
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
      const questions = normalizeQuestions(body.formQuestions ?? body.form_questions ?? body.questions);
      if (!questions) {
        return NextResponse.json({ error: "Field formQuestions atau questions wajib diisi." }, { status: 400 });
      }
      const jobDescription = String(body.jobDescription || body.job_description || "").trim();
      if (parsedCv.cv.text.length + jobDescription.length + questions.length > V1_MAX_INPUT) {
        return NextResponse.json({ error: "Ukuran input terlalu besar." }, { status: 413 });
      }

      const opts = extractCommonV1Options(body);
      if (!opts.ok) return opts.response;
      const aiEnv = await resolveV1AiEnv(user, body);
      if (!aiEnv.ok) return aiEnv.response;

      return handleV1Execution({
        username: user.username,
        jobType: "form_answers",
        requestId: opts.requestId,
        slot: "form_answers",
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
          embeddedLinks: parsedCv.cv.links,
          jobDescription,
          formQuestions: questions,
          language: opts.language || null,
          aiProvider: aiEnv.aiProvider || null,
          aiModel: aiEnv.aiModel || null,
          presetId: opts.presetId || null,
          promptId: opts.promptId || null,
        },
        executor: async () => {
          const res = await runV1AiPrompt({
            username: user.username,
            slot: "form_answers",
            rawPrompt: buildFormAnswersPrompt(parsedCv.cv.text, jobDescription, questions, opts.language),
            untrustedText: `${parsedCv.cv.text}\n${questions}\n${jobDescription}`,
            variables: {
              cv_content: parsedCv.cv.text,
              job_description: jobDescription,
              questions,
              language: opts.language || "",
            },
            childEnv: aiEnv.childEnv,
            aiProvider: aiEnv.aiProvider,
            aiModel: aiEnv.aiModel,
            presetId: opts.presetId,
            promptId: opts.promptId,
          });
          const obj = extractJsonObject(res.text) || {};
          const rawAnswers = Array.isArray(obj.answers) ? obj.answers : [];
          return {
            referenceCv: { format: parsedCv.cv.format, links: parsedCv.cv.links },
            answers: rawAnswers.map((item) => {
              const a = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
              return {
                question: String(a.question || ""),
                answer: String(a.answer || ""),
              };
            }),
            usage: res.usage,
            pipelineMeta: res.pipelineMeta,
          };
        },
      });
    },
    "api.form_answers.execute",
  );
}
