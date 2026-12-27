import { getDateKeyInTimeZone } from "@/lib/datetime-format";
import { resolveEffectiveTimezone } from "@/lib/timezone-settings-store";
import type { NextRequest } from "next/server";
import { userChildEnv } from "@/lib/career-ops";
import { withApiAuth } from "@/lib/user-context";
import { loadMasterConfig } from "@/lib/auth-rbac";
import { spawnHeadlessCli } from "@/lib/spawn-cli.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cliSubstitutionNotice, cliUnavailableError, resolveCliOrFallback } from "@/lib/clis";
import { callDirectAiWithUsage, hasConfiguredAiKey } from "@/lib/direct-ai";
import { preparePromptWithPipeline } from "@/lib/ai-pipeline-runtime";
import { careerOpsRoot, portalsConfigPath, readMemory } from "@/lib/career-ops";
import { runMyPortalsDiscovery } from "@/lib/core/my-portals-scan.mjs";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import * as yaml from "js-yaml";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { assembleDedupContext } from "@/lib/core/discover";
import { makeKnownOfferFilter } from "@/lib/explore-ai";
import { CAPS } from "@/lib/worker-capabilities.mjs";
import { scopeFrom } from "@/lib/claude-invocation.mjs";
import { fencingReport } from "@/lib/cli-fencing.mjs";
import { createKimiStderrFilter } from "@/lib/run-cli-support.mjs";
import { codexFencingSupported } from "@/lib/cli-fencing-probe.mjs";
import { spillOversizedPrompt } from "@/lib/oversized-prompt.mjs";
import { readJsonObject } from "@/lib/json-body";

const ADVISOR_SCOPE = scopeFrom("Read,WebFetch,WebSearch,Glob,Grep");

const CODEX_ISOLATION_FLAGS = ["--strict-config", "--ignore-user-config", "--ephemeral", "--skip-git-repo-check"];
const CODEX_OUTPUT_FLAG = "--output-last-message";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

const OUTPUT_CONTRACT = `

--- OUTPUT CONTRACT (the career-ops WEB is parsing your stream) ---
Follow modes/discover.md exactly. You are running headless for the web:
- You are a PROPOSER - never write a file (Write/Edit/Bash are disabled).
- Emit each candidate as ONE line, never inside a code fence:
  <<offer:{"url":"…","title":"…","company":"…","location":"…","source":"ai-search","why":"…","postedHint":"…","ats":"…","verification":"unconfirmed"}>>
  Valid JSON, one per line, the moment you're confident - stream them as you go.
- Between envelopes, narrate briefly (plain text) what you're searching - shown live as your reasoning.
- Be frugal (~3–6 searches, stop at a strong set). EVERY candidate is UNVERIFIED.
- Be a GENEROUS FINDER, not a judge: when a constraint (location, seniority, stage) can't be confirmed from the shallow signal, INCLUDE + flag the uncertainty in "why" - don't discard. NEVER score or judge fit; the A–F evaluation does that later, with the full JD.
- DEDUP: skip anything already known below; don't re-propose the user's existing companies.
`;

type PortalEntry = { name: string; careers_url: string; provider?: string };

function cleanStrings(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => String(x || "").trim()).filter(Boolean) : [];
}

async function fetchPortalTextExcerpt(rawUrl: string): Promise<string> {
  try {
    const res = await fetch(rawUrl, {
      method: "GET",
      redirect: "follow",
      cache: "no-store",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; career-ops/1.0)",
        Accept: "text/html,application/xhtml+xml,application/json",
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return `HTTP ${res.status}`;
    const raw = await res.text();
    const cleaned = raw
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return cleaned.slice(0, 1800);
  } catch (err) {
    return err instanceof Error ? `unreachable: ${err.message}` : "unreachable";
  }
}

async function isLivePostingUrl(rawUrl: string): Promise<boolean> {
  if (!/^https?:\/\//i.test(rawUrl)) return false;
  try {
    const res = await fetch(rawUrl, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; career-ops/1.0)",
        Accept: "text/html,application/xhtml+xml,application/json",
      },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404 || res.status === 410 || res.status >= 500) return false;
    return true;
  } catch {
    return false;
  }
}

async function filterVerifiedAiOffers(reply: string): Promise<string> {
  const lines = reply.split("\n");
  const offerIndices: Array<{ idx: number; url: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*<<offer:(\{.*\})>>\s*$/.exec(lines[i]);
    if (!m) continue;
    try {
      const parsed = JSON.parse(m[1]) as { url?: unknown };
      if (typeof parsed.url === "string") {
        offerIndices.push({ idx: i, url: parsed.url.trim() });
      }
    } catch {
      continue;
    }
  }
  if (offerIndices.length === 0) return reply;
  const checks = await Promise.all(offerIndices.map((item) => isLivePostingUrl(item.url)));
  let dropped = 0;
  const dropSet = new Set<number>();
  for (let i = 0; i < offerIndices.length; i++) {
    if (!checks[i]) {
      dropSet.add(offerIndices[i].idx);
      dropped += 1;
    }
  }
  const kept = lines.filter((_, idx) => !dropSet.has(idx));
  if (dropped > 0) {
    kept.push(`\nFiltered ${dropped} broken or expired job URL(s) (404/unreachable).`);
  }
  return kept.join("\n");
}

async function _POSTImpl(req: Request, actorUsername = "local") {
  const body = await readJsonObject<{ query?: string; autoPersonalize?: boolean; cliId?: string; aiProvider?: string; aiModel?: string; presetId?: string; promptId?: string }>(req);
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });
  const query = (body.query || "").trim();
  const masterCfg = await loadMasterConfig();
  const allowLocal = masterCfg.enableLocalAiEngine !== false;
  const allowDirect = masterCfg.enableDirectAiApi !== false;
  const requestedCliId = body.cliId || (!allowLocal ? "direct-api" : "");
  const autoPersonalize = body.autoPersonalize !== false;
  if (!requestedCliId) return Response.json({ error: "cliId required" }, { status: 400 });
  if (!query && !autoPersonalize) return Response.json({ error: "query required" }, { status: 400 });

  const resolved = allowLocal && requestedCliId !== "direct-api" ? resolveCliOrFallback(requestedCliId) : null;
  const childEnv = userChildEnv(process.env);
  const useDirectAi = allowDirect && (requestedCliId === "direct-api" || !resolved) && (hasConfiguredAiKey(childEnv) || Boolean(body.aiProvider));
  if (!resolved && !useDirectAi) {
    return Response.json(
      !allowLocal
        ? { error: "Local AI Engine tidak tersedia saat ini. Silakan konfigurasi API Key pada menu AI & Usage." }
        : cliUnavailableError(requestedCliId),
      { status: !allowLocal ? 400 : 404 },
    );
  }

  let mode: string;
  try {
    mode = fs.readFileSync(path.join(resolveCodeRoot(process.cwd(), process.env), "modes", "discover.md"), "utf8");
  } catch {
    return Response.json({ code: "MODE_MISSING", error: "AI search needs a newer career-ops - update to enable it." }, { status: 400 });
  }

  const dataRoot = careerOpsRoot();
  let profileRaw = "";
  let profileParsed: unknown = null;
  try {
    profileRaw = fs.readFileSync(getProfilePath(dataRoot), "utf8");
    profileParsed = yaml.load(profileRaw);
  } catch {
    profileRaw = "";
  }
  const hasProfile =
    !!profileParsed &&
    typeof profileParsed === "object" &&
    !Array.isArray(profileParsed) &&
    Object.values(profileParsed as Record<string, unknown>).some(
      (v) => v !== null && v !== undefined && v !== "" && (!Array.isArray(v) || v.length > 0),
    );
  if (!hasProfile) {
    return Response.json(
      {
        code: "PROFILE_MISSING",
        error: "Profile belum disetup. Silakan lengkapi profile Anda di halaman Config terlebih dahulu.",
      },
      { status: 400 },
    );
  }
  let cvRaw = "";
  try {
    cvRaw = fs.readFileSync(path.join(dataRoot, "cv.md"), "utf8");
  } catch {
    cvRaw = "";
  }
  const cvBlock = cvRaw.trim() ? `\n\n--- USER CV (cv.md) ---\n${cvRaw.trim().slice(0, 6000)}` : "";
  const profileBlock = profileRaw.trim() ? `\n\n--- USER PROFILE (config/profile.yml) ---\n${profileRaw.trim().slice(0, 2500)}` : "";

  const portalsPath = portalsConfigPath(dataRoot);
  let portalsDoc: Record<string, unknown> | null = null;
  try {
    const parsedPortals = yaml.load(fs.readFileSync(portalsPath, "utf8"));
    if (parsedPortals && typeof parsedPortals === "object" && !Array.isArray(parsedPortals)) {
      portalsDoc = parsedPortals as Record<string, unknown>;
    }
  } catch {
    portalsDoc = null;
  }

  const rawTracked = Array.isArray(portalsDoc?.tracked_companies) ? portalsDoc.tracked_companies : [];
  const enabledPortals: PortalEntry[] = [];
  for (const item of rawTracked) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (rec.enabled === false) continue;
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const careersUrl = typeof rec.careers_url === "string" ? rec.careers_url.trim() : "";
    const provider = typeof rec.provider === "string" ? rec.provider.trim() : "";
    if (!name || !/^https?:\/\//i.test(careersUrl)) continue;
    enabledPortals.push({ name, careers_url: careersUrl, provider: provider || undefined });
  }

  if (enabledPortals.length === 0) {
    return Response.json(
      {
        code: "PORTALS_MISSING",
        error: "Portal belum disetup. Tambahkan minimal 1 portal perusahaan aktif di menu Portals sebelum menjalankan AI Search.",
      },
      { status: 400 },
    );
  }

  const tf = (portalsDoc?.title_filter && typeof portalsDoc.title_filter === "object" ? portalsDoc.title_filter : {}) as Record<string, unknown>;
  const lf = (portalsDoc?.location_filter && typeof portalsDoc.location_filter === "object" ? portalsDoc.location_filter : {}) as Record<string, unknown>;
  const portalFilters = {
    positive: [],
    negative: cleanStrings(tf.negative),
    allow: [],
    alwaysAllow: cleanStrings(lf.always_allow),
    block: [],
    blockHard: cleanStrings(lf.block_hard),
    sinceDays: 30,
  };

  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  let livePortalOffers: Array<{ company?: string; title?: string; url?: string; location?: string; postedAt?: string; ats?: string }> = [];
  try {
    livePortalOffers = (await runMyPortalsDiscovery(portalFilters, {
      portalsPath,
      codeRoot,
      geminiApiKey: childEnv.GEMINI_API_KEY || "",
      signal: req.signal,
      onEvent: () => {},
    })) as typeof livePortalOffers;
  } catch {
    livePortalOffers = [];
  }

  const companiesWithOffers = new Set(livePortalOffers.map((o) => String(o.company || "").toLowerCase()));
  const portalsNeedingExcerpt = enabledPortals
    .filter((pt) => !companiesWithOffers.has(pt.name.toLowerCase()))
    .slice(0, 6);
  const excerpts = await Promise.all(
    portalsNeedingExcerpt.map(async (pt) => ({
      name: pt.name,
      url: pt.careers_url,
      text: await fetchPortalTextExcerpt(pt.careers_url),
    })),
  );

  const portalListText = enabledPortals
    .map((pt, i) => `${i + 1}. ${pt.name} | ${pt.careers_url}${pt.provider ? ` | provider: ${pt.provider}` : ""}`)
    .join("\n");
  const portalFilterNote = [
    cleanStrings(tf.positive).length ? `Preferred titles: ${cleanStrings(tf.positive).join(", ")}` : "",
    cleanStrings(lf.allow).length ? `Preferred locations: ${cleanStrings(lf.allow).join(", ")}` : "",
    cleanStrings(lf.block).length ? `Blocked locations: ${cleanStrings(lf.block).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" | ");
  const liveVacanciesText = livePortalOffers
    .slice(0, 45)
    .map(
      (o) =>
        `- [${o.company || "Portal"}] ${o.title || "Role"} | ${o.location || "unspecified"} | posted: ${o.postedAt || "recent"} | ${o.url}`,
    )
    .join("\n");
  const liveExcerptText = excerpts
    .map((ex) => `### ${ex.name} (${ex.url})\n${ex.text}`)
    .join("\n\n");

  const { lines, urls: knownUrls } = assembleDedupContext();
  const memory = readMemory();
  const memoryLine = memory.trim() ? `\n\nWHAT YOU KNOW ABOUT THE USER (persistent memory):\n${memory.trim()}` : "";
  const knownBlock = lines.length ? `\n\n--- ALREADY KNOWN (dedup - do NOT propose these) ---\n${lines.join("\n")}` : "";
  const effectiveTz = await resolveEffectiveTimezone();
  const today = getDateKeyInTimeZone(new Date(), effectiveTz);
  const portalsBlock = `\n\n--- CONFIGURED PORTALS (portals.yml) ---\n${portalListText}${portalFilterNote ? `\nFilters: ${portalFilterNote}` : ""}${liveVacanciesText ? `\n\n--- LIVE VACANCIES FETCHED TODAY (${today}) FROM CONFIGURED PORTALS ---\n${liveVacanciesText}` : ""}${liveExcerptText ? `\n\n--- LIVE PORTAL PAGE EXCERPTS (${today}) ---\n${liveExcerptText}` : ""}`;
  const freshnessRule = `\n\n--- FRESHNESS, PORTAL GROUNDING & URL ACCURACY ---\nToday is ${today}. Search and prioritize ONLY currently open, active job postings from the configured portals above (and their official ATS/career pages). Use the live vacancies and excerpts provided above plus live web search if available. Emit <<offer:{...}>> ONLY with exact, working posting URLs. Never invent or guess URLs from memory.`;
  const autoRoles = cleanStrings(tf.positive);
  const autoLocs = [...cleanStrings(lf.allow), ...cleanStrings(lf.always_allow)];
  const personalizedSummary = autoPersonalize
    ? [
        "Auto-personalize from the user's CV, profile, and locked portals.yml filters.",
        autoRoles.length ? `Target roles (title_filter): ${autoRoles.join(", ")}.` : "",
        autoLocs.length ? `Allowed locations (location_filter): ${autoLocs.join(", ")}.` : "",
      ].filter(Boolean).join(" ")
    : "";
  const effectiveIntent = [personalizedSummary, query].filter(Boolean).join("\n");
  const rawPrompt = `${mode}${OUTPUT_CONTRACT}${freshnessRule}${portalsBlock}${cvBlock}${profileBlock}${memoryLine}${knownBlock}\n\n--- USER INTENT ---\n${effectiveIntent}\n`;
  const prepared = await preparePromptWithPipeline({
    username: actorUsername,
    slot: "explore_discover",
    rawPrompt,
    untrustedText: query,
    variables: {
      query,
      profile: profileBlock,
      offers_data: liveVacanciesText,
    },
    presetIdOverride: body.presetId,
    templateIdOverride: body.promptId,
  });
  if (prepared.guardrailBlocked) {
    return Response.json({ error: prepared.guardrailReason || "Input diblokir oleh Guardrails." }, { status: 400 });
  }
  const prompt = prepared.prompt;

  if (useDirectAi) {
    try {
      const { text: rawReply, usage } = await callDirectAiWithUsage(prompt, childEnv, {
        webSearch: true,
        providerOverride: body.aiProvider,
        modelOverride: body.aiModel,
        temperature: prepared.preset.temperature,
      });
      const filtered = await filterVerifiedAiOffers(rawReply);
      const hasAnyOffer = filtered.split(/\r?\n/).some((l) => /<<offer:\{/.test(l) || (l.trim().startsWith("{") && l.includes('"url"')));
      const diag = !hasAnyOffer && !/Filtered \d+ broken/i.test(filtered)
        ? `\nRespons AI (${usage.provider}/${usage.model}) tidak menghasilkan kandidat lowongan valid: ${rawReply.replace(/\s+/g, " ").trim().slice(0, 260)}`
        : "";
      const reply = `${filtered}${diag}\n<<usage:${JSON.stringify(usage)}>>\n`;
      const encoder = new TextEncoder();
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(reply || "_(no output)_"));
            controller.close();
          },
        }),
        { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } },
      );
    } catch (err) {
      return Response.json({ error: err instanceof Error ? err.message : "Direct AI request failed" }, { status: 500 });
    }
  }

  const { spec, binPath } = resolved!;
  const cliId = spec.id;
  const substitution = cliSubstitutionNotice(resolved!);

  const isClaude = cliId === "claude";
  const isCodex = cliId === "codex";

  if (isCodex && !(await codexFencingSupported(binPath, { alsoRequiresInExec: [...CODEX_ISOLATION_FLAGS, CODEX_OUTPUT_FLAG] }))) {
    return Response.json(
      {
        code: "CODEX_UNSUPPORTED",
        error:
          "Codex CLI does not support the required read-only execution flags. Update Codex and try again.",
      },
      { status: 400 },
    );
  }

  let childCwd: string;

  if (isCodex) {
    try {
      childCwd = fs.mkdtempSync(
        path.join(os.tmpdir(), "career-ops-codex-"),
      );
    } catch {
      return Response.json(
        {
          code: "CODEX_TEMP_DIR_FAILED",
          error: "AI search could not create an isolated Codex workspace.",
        },
        { status: 400 },
      );
    }
  } else {
    childCwd = careerOpsRoot();
  }

  const codexResultFile = isCodex
    ? path.join(childCwd, "final-response.txt")
    : undefined;

  const buildArgs = (p: string) => isClaude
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
    : isCodex
      ? [

          "exec",
          ...CODEX_ISOLATION_FLAGS,
          CODEX_OUTPUT_FLAG,
          codexResultFile!,
          p,
        ]
      : spec.args(p);

  const useCodexProcessGroup =
    isCodex && process.platform !== "win32";

  const cleanupChildCwd = () => {
    if (!isCodex) return;
    try {
      fs.rmSync(childCwd, { recursive: true, force: true });
    } catch {
      
    }
  };

  let child;
  let spill: ReturnType<typeof spillOversizedPrompt> | undefined;
  try {

    spill = spillOversizedPrompt({
      prompt,
      buildArgs,
      binPath,
      fencing: { cliId, capabilities: CAPS.webSearchOnly },
      root: childCwd,
    });
    child = spawnHeadlessCli(
      binPath,
      spill.args,
      { cwd: childCwd, env: userChildEnv(process.env), detached: useCodexProcessGroup },
      { cliId, capabilities: CAPS.webSearchOnly },
    );
  } catch (e) {

    spill?.cleanup?.();
    cleanupChildCwd();
    return Response.json({ error: e instanceof Error ? e.message : "failed to start the CLI" }, { status: 500 });
  }

  const encoder = new TextEncoder();

  let closed = false;
  let killer: ReturnType<typeof setTimeout> | undefined;
  let forceKill: ReturnType<typeof setTimeout> | undefined;

  const isCodexProcessGroupAlive = () => {
    if (!useCodexProcessGroup || !child.pid) return false;

    try {
      process.kill(-child.pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  const clearTerminationTimers = () => {
    if (killer) {
      clearTimeout(killer);
      killer = undefined;
    }

    if (forceKill && !isCodexProcessGroupAlive()) {
      clearTimeout(forceKill);
      forceKill = undefined;
    }
  };

  const signalChild = (signal: NodeJS.Signals): boolean => {
    if (useCodexProcessGroup && child.pid) {
      try {
        process.kill(-child.pid, signal);
        return true;
      } catch {
        
      }
    }

    try {
      return child.kill(signal);
    } catch {
      return false;
    }
  };

  const terminateChild = () => {
    const termSent = signalChild("SIGTERM");

    if (!isCodex || !termSent || forceKill) return;

    forceKill = setTimeout(() => {
      signalChild("SIGKILL");
      forceKill = undefined;
    }, 5_000);

    forceKill.unref?.();
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let buf = "";
      let emitted = false;
      let codexStderr = "";
      killer = setTimeout(() => {
        terminateChild();
      }, 480_000);
      const safeClose = () => {
        if (!closed) {
          closed = true;
          clearTerminationTimers();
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

      const knownFilter = makeKnownOfferFilter(knownUrls);
      const emitAi = (s: string) => {
        if (!s) return;
        emitted = true;
        safeEnqueue(knownFilter.feed(s));
      };

      const fencing = fencingReport({ cliId, cliName: spec.name, capabilities: CAPS.webSearchOnly });
      if (fencing.notice) safeEnqueue(`⚠️ ${fencing.notice}

`);
      if (substitution) safeEnqueue(`⚠️ ${substitution}\n\n`);

      const kimiStderr = cliId === "kimi" ? createKimiStderrFilter() : null;
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (d: string) => {
        if (closed) return;

        if (isCodex) return;

        if (!isClaude) {
          emitAi(d.toString());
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
              if (typeof text === "string") emitAi(text);
            }
          } catch {
            
          }
        }
      });
      child.stderr.on("data", (d: string) => {
        const s = d.toString();

        if (isCodex) {

          codexStderr = (codexStderr + s).slice(-16_000);
          return;
        }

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
        safeEnqueue(`
[error launching ${spec.name}: ${e.message}]`);
        spill?.cleanup?.();
        cleanupChildCwd();
        safeClose();
      });

      child.on("close", (code) => {
        clearTerminationTimers();
        const kimiTail = kimiStderr?.flush();
        if (kimiTail) safeEnqueue(`\n[${spec.name}] ${kimiTail}\n`);

        spill?.cleanup?.();

        if (closed) {
          cleanupChildCwd();
          return;
        }

        if (isCodex) {
          let finalText = "";

          try {
            if (codexResultFile && fs.existsSync(codexResultFile)) {
              finalText = fs.readFileSync(codexResultFile, "utf8").trim();
            }
          } catch {
            
          }

          if (finalText) {
            emitAi(finalText);
            safeEnqueue(knownFilter.flush());
          } else if (code !== 0) {
            const diagnosticText = codexStderr.trim();
            const diagnosticsCaptured = diagnosticText.length > 0;

            if (diagnosticsCaptured) {
              const lowerDiagnostics = diagnosticText.toLowerCase();
              const diagnosticMarkers = [
                "error",
                "fatal",
                "failed",
                "denied",
                "not found",
                "invalid",
                "unsupported",
              ].filter((marker) => lowerDiagnostics.includes(marker));

              console.error("[Codex AI search exited without a final response]", {
                exitCode: code ?? "unknown",
                stderrBytes: Buffer.byteLength(diagnosticText, "utf8"),
                stderrLines: diagnosticText.split(/\r?\n/).length,
                diagnosticMarkers,
              });
            }

            safeEnqueue(
              `
[Codex exited with code ${code ?? "unknown"}${
                diagnosticsCaptured ? "; diagnostic output captured" : ""
              }]
`,
            );
          } else if (!emitted) {
            safeEnqueue("_(no final output from Codex)_");
          }

          cleanupChildCwd();
          safeClose();
          return;
        }

        safeEnqueue(knownFilter.flush());
        if (!emitted) safeEnqueue("_(no output - is the CLI authenticated?)_");
        safeClose();
      });
    },
    cancel() {
      closed = true;

      if (killer) {
        clearTimeout(killer);
        killer = undefined;
      }

      terminateChild();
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

export async function POST(req: NextRequest) {
  return withApiAuth(req, (actor) => _POSTImpl(req as any, actor?.username || "local"));
}
