import type { NextRequest } from "next/server";
import { userChildEnv } from "@/lib/career-ops";
import { getClientIpFromRequest, withApiAuth } from "@/lib/user-context";
import { loadMasterConfig } from "@/lib/auth-rbac";
import { pathToFileURL } from "node:url";
import { buildConversationContext, MAX_CHAT_BYTES } from "@/lib/assistant-history.mjs";
import { spillOversizedPrompt } from "@/lib/oversized-prompt.mjs";
import { spawnHeadlessCli } from "@/lib/spawn-cli.mjs";
import { cliSubstitutionNotice, cliUnavailableError, resolveCliOrFallback } from "@/lib/clis";
import { callDirectAiWithUsage, hasConfiguredAiKey, streamDirectAi } from "@/lib/direct-ai";
import { classifyAiError, computeBackoffMs, getSelfHealConfig, recordSelfHealTrace } from "@/lib/ai-self-heal";
import { preparePromptWithPipeline } from "@/lib/ai-pipeline-runtime";
import { humanizeAiText } from "@/lib/ai-pipeline";
import { careerOpsRoot, readMemory, doctorState, rootScript } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { profileRef } from "@/lib/core/profile-path.mjs";
import { buildSystemPreamble } from "@/lib/assistant-preamble.mjs";
import { CAPS } from "@/lib/worker-capabilities.mjs";
import { scopeFrom } from "@/lib/claude-invocation.mjs";
import { fencingReport } from "@/lib/cli-fencing.mjs";
import { createKimiStderrFilter } from "@/lib/run-cli-support.mjs";

const ADVISOR_SCOPE = scopeFrom("Read,WebFetch,Glob,Grep");
import { readPersonalizationState } from "@/lib/personalization-file.mjs";
import { readJsonObject } from "@/lib/json-body";

async function personalizationGeneric(): Promise<string[] | null> {
  try {
    const core = await import(/* webpackIgnore: true */ pathToFileURL(rootScript("lib/personalization")).href);
    return readPersonalizationState(careerOpsRoot(), resolveCodeRoot(process.cwd(), process.env), core).sections
      .filter((s: { state: string }) => s.state !== "filled")
      .map((s: { heading: string }) => s.heading.replace(/^## Your /, "").toLowerCase());
  } catch {
    return null;
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Msg = { role: "user" | "assistant"; content: string };

const MAX_BODY_BYTES = 4 * MAX_CHAT_BYTES;

async function _POSTImpl(req: Request, actorUsername = "local") {
  const body = await readJsonObject<{ message?: string; cliId?: string; history?: Msg[]; pageContext?: string; aiProvider?: string; aiModel?: string; presetId?: string; promptId?: string }>(req, { maxBytes: MAX_BODY_BYTES });
  if (!body) return new Response(JSON.stringify({ error: "bad json" }), { status: 400 });
  const { message, cliId: requestedCliId, pageContext } = body;
  if (!message) {
    return new Response(JSON.stringify({ error: "message required" }), { status: 400 });
  }

  const masterCfg = await loadMasterConfig();
  const allowLocal = masterCfg.enableLocalAiEngine !== false;
  const allowDirect = masterCfg.enableDirectAiApi !== false;
  const resolved = allowLocal && requestedCliId && requestedCliId !== "direct-api" ? resolveCliOrFallback(requestedCliId) : null;
  const childEnv = userChildEnv();
  const useDirectAi = allowDirect && !resolved && hasConfiguredAiKey(childEnv);
  if (!resolved && !useDirectAi) {
    const errPayload = !allowLocal
      ? { error: "Local AI Engine dinonaktifkan oleh Administrator. Silakan atur API Key pada menu AI & Usage untuk menggunakan Direct AI API." }
      : cliUnavailableError(requestedCliId || "");
    return new Response(JSON.stringify(errPayload), {
      status: !allowLocal ? 400 : 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  let convo: string;
  try { convo = buildConversationContext(body.history ?? []); }
  catch { return Response.json({ error: "Invalid conversation history" }, { status: 400 }); }
  const pageLine = pageContext
    ? `\n\nCURRENT PAGE (the user is looking at this right now): ${pageContext}\nWhen the user's message is ambiguous ("this", "it", "apply", "evaluate this", "draft it"), assume it refers to what's on the current page.`
    : "";
  const memory = readMemory();
  const memoryLine = memory.trim()
    ? `\n\nWHAT YOU KNOW ABOUT THE USER (persistent memory - carries across sessions and CLIs):\n${memory.trim()}`
    : "\n\n(No persistent memory about the user yet - learn and use <<remember:>> as you go.)";

  const { hasCv, onboardingNeeded, missing } = doctorState();

  const generic = await personalizationGeneric();
  const personalizationLine = generic === null
    ? "\n- Personalization: could not be read right now - do NOT emit setPersonalization and do NOT say it is complete; if the user asks, tell them the personalization file could not be read"
    : generic.length
      ? `\n- Personalization still on the template (ask about these, then setPersonalization): ${generic.join(", ")}`
      : "\n- Personalization: filled";
  const setupLine = onboardingNeeded || generic === null || generic.length
    ? `\n\nSETUP STATE (authoritative - the SAME signal the home screen uses; trust it over guessing, and do NOT re-ask for anything already on file):\n- CV on file (cv.md): ${hasCv ? "YES - do NOT ask for it again; read it to be concrete" : "NO - this is the first thing to collect"}\n- Still missing: ${missing.length ? missing.join(", ") : "nothing"}${personalizationLine}\nWhen onboarding, START at the first item actually missing. If the CV is already on file, SKIP step 1 entirely and go straight to the next missing prerequisite (usually the profile - target roles, comp, location), then the personalization sections still on the template.`
    : `\n\nSETUP STATE: this user is fully set up (CV + profile + scanner + personalization all on file). Do NOT run onboarding or ask for a CV - just help them with what they actually asked.`;
  const rawPrompt = `${buildSystemPreamble(profileRef(careerOpsRoot()))}${setupLine}${memoryLine}${pageLine}\n\n--- Conversation ---\n${convo}\nUser: ${message}\nAssistant:`;
  const prepared = await preparePromptWithPipeline({
    username: actorUsername,
    slot: "assistant_chat",
    rawPrompt,
    untrustedText: message,
    variables: {
      memory: memory.trim(),
      setup_state: setupLine,
      page_context: pageContext || "",
    },
    presetIdOverride: body.presetId,
    templateIdOverride: body.promptId,
  });
  if (prepared.guardrailBlocked) {
    return new Response(
      JSON.stringify({ error: prepared.guardrailReason || "Input diblokir oleh Guardrails." }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }
  const prompt = prepared.prompt;

  if (useDirectAi) {
    const encoder = new TextEncoder();
    const reqId = req.headers.get("x-request-id") || undefined;
    const reqIp = getClientIpFromRequest(req);
    const directStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let streamClosed = false;
        const pushText = (chunk: string) => {
          if (streamClosed || !chunk) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            streamClosed = true;
          }
        };
        const closeSafe = () => {
          if (streamClosed) return;
          streamClosed = true;
          try {
            controller.close();
          } catch {
          }
        };
        const selfHealCfg = await getSelfHealConfig();
        let activeProvider = body.aiProvider;
        let activeModel = body.aiModel;
        let attempt = 0;
        try {
          while (true) {
          let emittedAny = false;
          try {
            await streamDirectAi(
              prompt,
              childEnv,
              {
                providerOverride: activeProvider,
                modelOverride: activeModel,
                temperature: prepared.preset.temperature,
              },
              (chunk) => {
                if (chunk) {
                  emittedAny = true;
                  pushText(chunk);
                }
              },
            );
            if (!emittedAny) {
              const { text: fallbackReply } = await callDirectAiWithUsage(prompt, childEnv, {
                providerOverride: activeProvider,
                modelOverride: activeModel,
                temperature: prepared.preset.temperature,
              });
              if (fallbackReply) {
                emittedAny = true;
                pushText(fallbackReply);
              } else {
                throw new Error("Empty response from AI");
              }
            }
            return;
          } catch (err) {
            const cls = classifyAiError(err, selfHealCfg);
            const canRetry = !emittedAny && cls.retryable && attempt < selfHealCfg.maxAttempts;
            const useFallback =
              canRetry &&
              cls.strategy === "fallback_model" &&
              Boolean(selfHealCfg.fallbackModel) &&
              activeModel !== selfHealCfg.fallbackModel;
            if (!canRetry) {
              await recordSelfHealTrace({
                requestId: reqId,
                ip: reqIp,
                username: actorUsername,
                method: "POST",
                path: "/api/assistant",
                status: 500,
                error: err,
                selfHeal: {
                  category: cls.category,
                  attempt,
                  maxAttempts: selfHealCfg.maxAttempts,
                  plannedAction: cls.plannedAction,
                  appliedAction: emittedAny
                    ? "Stopped because partial stream output was already emitted."
                    : "Stopped after reaching safety brake or non-retryable error.",
                  outcome: "failed",
                  model: activeModel || null,
                  fallbackModel: selfHealCfg.fallbackModel || null,
                  feature: "assistant_chat",
                },
              });
              const msg = err instanceof Error ? err.message : "Direct AI request failed";
              pushText(`\n⚠️ ${msg}`);
              return;
            }
            attempt += 1;
            if (useFallback) {
              activeProvider = undefined;
              activeModel = selfHealCfg.fallbackModel;
            }
            const waitMs = cls.strategy === "retry_backoff" ? computeBackoffMs(selfHealCfg.baseBackoffMs, attempt) : 0;
            await recordSelfHealTrace({
              requestId: reqId,
              ip: reqIp,
              username: actorUsername,
              method: "POST",
              path: "/api/assistant",
              status: 200,
              error: err,
              selfHeal: {
                category: cls.category,
                attempt,
                maxAttempts: selfHealCfg.maxAttempts,
                plannedAction: cls.plannedAction,
                appliedAction: useFallback
                  ? `Switch to fallback model ${selfHealCfg.fallbackModel} (attempt ${attempt}/${selfHealCfg.maxAttempts})`
                  : waitMs > 0
                    ? `Retry after ${waitMs}ms backoff (attempt ${attempt}/${selfHealCfg.maxAttempts})`
                    : `Retry stream request (attempt ${attempt}/${selfHealCfg.maxAttempts})`,
                outcome: useFallback ? "fallback" : "retrying",
                model: activeModel || null,
                fallbackModel: selfHealCfg.fallbackModel || null,
                feature: "assistant_chat",
              },
            });
            if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
            }
          }
        } finally {
          closeSafe();
        }
      },
    });
    return new Response(directStream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
        "Content-Encoding": "identity",
      },
    });
  }

  const { spec, binPath } = resolved!;
  const cliId = spec.id;
  const substitution = cliSubstitutionNotice(resolved!);
  const isClaude = cliId === "claude";

  const argsFor = (p: string) => (isClaude
    ? [
        "-p",
        p,
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-partial-messages",
        "--permission-mode",
        "acceptEdits",

        "--strict-mcp-config",
        "--allowedTools",
        ADVISOR_SCOPE.allowed,
        "--disallowedTools",
        ADVISOR_SCOPE.disallowed,
      ]
    : spec.args(p));

  let child;
  let spill: ReturnType<typeof spillOversizedPrompt> | undefined;
  try {

    spill = spillOversizedPrompt({
      prompt,
      buildArgs: argsFor,
      binPath,
      fencing: { cliId, capabilities: CAPS.networkReadOnly },
      root: careerOpsRoot(),
    });
    child = spawnHeadlessCli(
      binPath,
      spill.args,
      { cwd: careerOpsRoot(), env: userChildEnv(process.env) },
      { cliId, capabilities: CAPS.networkReadOnly },
    );
  } catch (e) {
    spill?.cleanup?.();

    return Response.json({ error: e instanceof Error ? e.message : "failed to start the CLI" }, { status: 500 });
  }

  const encoder = new TextEncoder();

  let closed = false;
  let killer: ReturnType<typeof setTimeout> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let buf = "";
      let emitted = false;
      killer = setTimeout(() => {
        try {
          child.kill("SIGTERM");
        } catch {
          
        }
      }, 90_000);
      const safeClose = () => {
        if (!closed) {
          closed = true;
          if (killer) clearTimeout(killer);

          spill?.cleanup?.();
          try {
            controller.close();
          } catch {
            
          }
        }
      };
      const safeEnqueue = (s: string): boolean => {
        if (closed || !s) return false;
        try {
          controller.enqueue(encoder.encode(s));
          return true;
        } catch {
          closed = true;
          return false;
        }
      };
      const emit = (s: string) => {
        if (safeEnqueue(s)) emitted = true;
      };

      const fencing = fencingReport({ cliId, cliName: spec.name, capabilities: CAPS.networkReadOnly });
      if (fencing.notice) safeEnqueue(`⚠️ ${fencing.notice}

`);
      if (substitution) safeEnqueue(`⚠️ ${substitution}\n\n`);

      const kimiStderr = cliId === "kimi" ? createKimiStderrFilter() : null;
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (d: string) => {
        if (closed) return;
        if (!isClaude) {
          emit(d.toString());
          return;
        }

        buf += d.toString();
        let nl: number;
        while ((nl = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          try {
            const obj = JSON.parse(line);
            if (obj.type === "stream_event" && obj.event?.type === "content_block_delta") {
              const text = obj.event.delta?.text;
              if (typeof text === "string") emit(text);
            }
          } catch {
            
          }
        }
      });
      child.stderr.on("data", (d: string) => {
        const s = d.toString();
        if (kimiStderr) {
          const errors = kimiStderr.push(s);
          if (errors) safeEnqueue(`\n[${spec.name}] ${errors}\n`);
          return;
        }
        if (/error|not found|denied|fatal/i.test(s)) {
          safeEnqueue(`\n[${spec.name}] ${s.trim()}\n`);
        }
      });
      child.on("error", (e) => {
        safeEnqueue(`\n[error launching ${spec.name}: ${e.message}]`);
        safeClose();
      });
      child.on("close", () => {
        const kimiTail = kimiStderr?.flush();
        if (kimiTail) safeEnqueue(`\n[${spec.name}] ${kimiTail}\n`);
        if (!emitted) {
          safeEnqueue("_(no output - is the CLI authenticated?)_");
        }
        safeClose();
      });
    },
    cancel() {
      closed = true;
      if (killer) clearTimeout(killer);

      spill?.cleanup?.();
      try {
        child.kill("SIGTERM");
      } catch {
        
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, async () => {
    const master = await loadMasterConfig();
    const env = userChildEnv();
    const directAiLabel = env.GEMINI_API_KEY?.trim()
      ? "Gemini API"
      : env.OPENROUTER_API_KEY?.trim()
        ? "OpenRouter API"
        : env.OPENAI_API_KEY?.trim()
          ? "OpenAI API"
          : env.ANTHROPIC_API_KEY?.trim()
            ? "Anthropic API"
            : null;
    return Response.json({
      directAiLabel,
      hasApiKey: Boolean(directAiLabel),
      enableLocalAiEngine: master.enableLocalAiEngine !== false,
      enableDirectAiApi: master.enableDirectAiApi !== false,
    });
  });
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (actor) => _POSTImpl(req as any, actor?.username || "local"));
}
