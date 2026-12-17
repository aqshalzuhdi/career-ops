import { NextResponse, type NextRequest } from "next/server";
import {
  extractCommonV1Options,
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

function buildAssistantPrompt(message: string, history: unknown, cvText?: string, contextText?: string, language?: string): string {
  const histStr = Array.isArray(history)
    ? history
        .slice(-12)
        .map((m) => {
          const item = m && typeof m === "object" ? (m as Record<string, unknown>) : {};
          return `${String(item.role || "user").toUpperCase()}: ${String(item.content || "")}`;
        })
        .join("\n")
    : "";
  const langRule = language ? `Respond in "${language}".` : "Match the user's message language.";
  return `You are a concise, practical career assistant. Answer the user's question directly and accurately. Do not invent facts about the user. ${langRule}
${cvText ? `\nREFERENCE CV:\n"""\n${cvText}\n"""` : ""}
${contextText ? `\nEXTRA CONTEXT:\n"""\n${contextText}\n"""` : ""}
${histStr ? `\nCONVERSATION HISTORY:\n${histStr}` : ""}

USER MESSAGE:
${message}`;
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      const parsedBody = await parseJsonBody(req);
      if (!parsedBody.ok) return parsedBody.response;
      const body = parsedBody.body;

      const message = String(body.message || body.prompt || "").trim();
      if (!message) return NextResponse.json({ error: "Field message wajib diisi." }, { status: 400 });

      const parsedCv = await parseOptionalReferenceCv(body);
      if (!parsedCv.ok) return parsedCv.response;
      const contextText = typeof body.context === "string" ? body.context.trim() : "";
      if (message.length + contextText.length + (parsedCv.cv?.text.length || 0) > V1_MAX_INPUT) {
        return NextResponse.json({ error: "Ukuran input terlalu besar." }, { status: 413 });
      }

      const opts = extractCommonV1Options(body);
      if (!opts.ok) return opts.response;
      const aiEnv = await resolveV1AiEnv(user, body);
      if (!aiEnv.ok) return aiEnv.response;

      return handleV1Execution({
        username: user.username,
        jobType: "assistant",
        requestId: opts.requestId,
        slot: "assistant_chat",
        presetId: opts.presetId,
        promptId: opts.promptId,
        runAsync: opts.runAsync,
        callbackUrl: opts.callbackUrl,
        callbackToken: opts.callbackToken,
        referenceFormat: parsedCv.cv?.format || null,
        model: aiEnv.aiModel,
        modelScope: aiEnv.modelScope,
        queuePayload: {
          message,
          context: contextText || null,
          referenceCv: parsedCv.cv?.text || null,
          history: Array.isArray(body.history) ? body.history.slice(-12) : [],
          language: opts.language || null,
          aiProvider: aiEnv.aiProvider || null,
          aiModel: aiEnv.aiModel || null,
          presetId: opts.presetId || null,
          promptId: opts.promptId || null,
        },
        executor: async () => {
          const res = await runV1AiPrompt({
            username: user.username,
            slot: "assistant_chat",
            rawPrompt: buildAssistantPrompt(message, body.history, parsedCv.cv?.text, contextText || undefined, opts.language),
            untrustedText: message,
            variables: { message, cv_content: parsedCv.cv?.text || "", context: contextText },
            childEnv: aiEnv.childEnv,
            aiProvider: aiEnv.aiProvider,
            aiModel: aiEnv.aiModel,
            presetId: opts.presetId,
            promptId: opts.promptId,
          });
          return {
            ...(parsedCv.cv ? { referenceCv: { format: parsedCv.cv.format, links: parsedCv.cv.links } } : {}),
            reply: res.text.trim(),
            usage: res.usage,
            pipelineMeta: res.pipelineMeta,
          };
        },
      });
    },
    "api.assistant.execute",
  );
}
