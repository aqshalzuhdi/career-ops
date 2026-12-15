import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { loadMasterConfig } from "@/lib/auth-rbac";
import fs from "node:fs";
import path from "node:path";
import { cliSubstitutionNotice, cliUnavailableError, resolveCliOrFallback } from "@/lib/clis";
import { careerOpsRoot, readMemory, userChildEnv } from "@/lib/career-ops";
import { callDirectAiWithUsage, hasConfiguredAiKey } from "@/lib/direct-ai";
import { preparePromptWithPipeline } from "@/lib/ai-pipeline-runtime";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { profileRef } from "@/lib/core/profile-path.mjs";
import { getSession } from "@/lib/apply/session";
import { resolveSessionCv } from "@/lib/apply/cv";
import { applyCvSource } from "@/lib/apply/cv-source.mjs";
import { buildAnswerPrompt } from "@/lib/apply/answer-prompt.mjs";
import { blankUnknownDraft, readApplyProfile } from "@/lib/apply/blank-unknown.mjs";
import { guardAiDirectedAnswers } from "@/lib/apply/ai-directed-field.mjs";
import { runPlanner } from "@/lib/apply/planner";
import { extractJsonObject } from "@/lib/extract-json-object.mjs";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 320;

async function _POSTImpl(req: Request, actorUsername = "local") {
  const body = await readJsonObject<{ sessionId?: string; cliId?: string; company?: string; application?: string; aiProvider?: string; aiModel?: string; presetId?: string; promptId?: string }>(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });
  const { sessionId, cliId: requestedCliId, company, application, aiProvider, aiModel, presetId, promptId } = body;

  if (company !== undefined && typeof company !== "string") {
    return Response.json({ error: "company must be a string" }, { status: 400 });
  }
  if (application !== undefined && typeof application !== "string") {
    return Response.json({ error: "application must be a string" }, { status: 400 });
  }
  const t0 = Date.now();
  const encoder = new TextEncoder();
  const logPath = path.join(careerOpsRoot(), ".career-ops-web", "apply-prefill.log");
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
  } catch {
    
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (obj: unknown) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
        } catch {
          
        }
      };
      const log = (m: string) => {
        const el = Date.now() - t0;
        emit({ t: "log", m, el });
        try {
          fs.appendFileSync(logPath, `${new Date(t0 + el).toISOString()} [+${(el / 1000).toFixed(1)}s] ${m}\n`);
        } catch {
          
        }
      };

      let failed = false;
      const fail = (m: string, raw?: string) => {
        if (failed) return;
        failed = true;
        log(`ERROR: ${m}`);
        emit({ t: "error", m, raw });
        controller.close();
      };
      try {
        fs.appendFileSync(logPath, `\n===== prefill ${new Date(t0).toISOString()} session=${sessionId} cli=${requestedCliId} =====\n`);
      } catch {
        
      }

      const s = sessionId ? getSession(sessionId) : undefined;
      if (!s) return fail("apply session not found (it may have expired)");
      const masterCfg = await loadMasterConfig();
      const allowLocal = masterCfg.enableLocalAiEngine !== false;
      const allowDirect = masterCfg.enableDirectAiApi !== false;
      const childEnv = userChildEnv(process.env);
      const resolved = allowLocal && requestedCliId && requestedCliId !== "direct-api" ? resolveCliOrFallback(requestedCliId) : null;
      const useDirectAi = allowDirect && !resolved && hasConfiguredAiKey(childEnv);
      if (!resolved && !useDirectAi) {
        return fail(
          !allowLocal
            ? "Local AI Engine dinonaktifkan oleh Administrator. Silakan atur API Key di AI & Usage."
            : cliUnavailableError(requestedCliId ?? "").error,
        );
      }

      const mem = readMemory().trim();
      const cvPath = await resolveSessionCv({ company, application, title: s.title });
      const cvSource = cvPath ? applyCvSource(careerOpsRoot(), cvPath) : null;
      const prompt = buildAnswerPrompt({ title: s.title, fields: s.fields, memory: mem, cvSource, profile: profileRef(careerOpsRoot()) });

      log(`Form: "${s.title}" · ${s.fields.length} fields · prompt ${prompt.length} chars · memory ${mem.length} chars`);
      log(`CV source: ${cvSource ?? "none found - answers will come from cv.md"}`);

      let rawReply = "";
      if (useDirectAi) {
        log("Planner: Direct AI API");
        const readOpt = (p: string) => { try { return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : ""; } catch { return ""; } };
        const cvMd = readOpt(path.join(careerOpsRoot(), "cv.md"));
        const profileYaml = readOpt(getProfilePath(careerOpsRoot()));
        const rawDirectPrompt = `${prompt}\n\n--- INLINED WORKSPACE CONTEXT (no filesystem tools) ---\n${cvMd ? `--- CV (cv.md) ---\n${cvMd}\n\n` : ""}${profileYaml ? `--- PROFILE ---\n${profileYaml}\n` : ""}`;
        const prepared = await preparePromptWithPipeline({
          username: actorUsername,
          slot: "apply_prefill",
          rawPrompt: rawDirectPrompt,
          untrustedText: s.title,
          variables: {
            title: s.title,
            fields: s.fields.map((f) => f.label).join("\n"),
            memory: mem,
            cv_content: cvMd,
          },
          presetIdOverride: typeof presetId === "string" ? presetId : undefined,
          templateIdOverride: typeof promptId === "string" ? promptId : undefined,
        });
        if (prepared.guardrailBlocked) {
          return fail(prepared.guardrailReason || "Input diblokir oleh Guardrails.");
        }
        try {
          const { text: reply, usage } = await callDirectAiWithUsage(prepared.prompt, childEnv, {
            providerOverride: typeof aiProvider === "string" ? aiProvider : undefined,
            modelOverride: typeof aiModel === "string" ? aiModel : undefined,
            temperature: prepared.preset.temperature,
          });
          rawReply = reply;
        } catch (err) {
          return fail(err instanceof Error ? err.message : "Direct AI API failed to fill form");
        }
      } else {
        const { spec, binPath } = resolved!;
        const cliId = spec.id;
        const substitution = cliSubstitutionNotice(resolved!);
        if (substitution) log(substitution);
        log(`Planner: ${cliId} (${binPath})`);
        const result = await runPlanner({
          cliId,
          spec,
          binPath,
          prompt,
          fieldCount: s.fields.length,
          cwd: careerOpsRoot(),
          t0,
          log,
        });
        if (result.refused) return fail(result.refused);
        log(`Planner exited code=${result.code} signal=${result.signal} · ${result.buf.length} chars total`);
        log(`output head: ${result.buf.slice(0, 100).replace(/\s+/g, " ") || "(empty)"}`);
        log(`output tail: ${result.buf.slice(-100).replace(/\s+/g, " ") || "(empty)"}`);
        if (!result.buf.trim()) {
          return fail(result.signal ? "planner was killed before producing any output (try again / smaller form)" : "planner produced no output (check the CLI works in this folder)");
        }
        rawReply = result.buf;
      }

      const { obj, truncated } = extractJsonObject(rawReply);
      if (!obj) {
        return fail(
          "couldn't parse the planner's answer as JSON",
          rawReply.slice(-300),
        );
      }
      let profile;
      try {
        profile = readApplyProfile(careerOpsRoot());
      } catch (error) {
        return fail(error instanceof Error ? error.message.slice(0, 200) : "could not read the profile");
      }

      const { answers, flagged } = guardAiDirectedAnswers(s.fields, blankUnknownDraft(s.fields, obj, profile));
      const count = Object.keys(answers).length;
      log(`Parsed ${count} answers${truncated ? " (RECOVERED from truncated output - some fields may be missing)" : ""}`);
      if (flagged.length) log(`Left ${flagged.length} AI-directed field(s) for you: ${flagged.join(", ")}`);
      emit({ t: "done", answers, truncated, count });
      controller.close();
    },
  });

  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (actor) => _POSTImpl(req as any, actor?.username || "local"));
}
