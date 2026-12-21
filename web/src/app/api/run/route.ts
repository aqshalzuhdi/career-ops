import type { NextRequest } from "next/server";
import { userChildEnv } from "@/lib/career-ops";
import { getActiveUserContext, getClientIpFromRequest, withApiAuth } from "@/lib/user-context";
import { loadMasterConfig } from "@/lib/auth-rbac";
import { syncUserFilesWithU3 } from "@/lib/u3-storage";

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { cliSubstitutionNotice, cliUnavailableError, resolveCliOrFallback } from "@/lib/clis";
import { callDirectAiWithUsage, hasConfiguredAiKey } from "@/lib/direct-ai";
import { buildReportContinuationPrompt, buildReportRepairPrompt, classifyAiError, computeBackoffMs, getSelfHealConfig, isGateRefusalOutput, isReportEnvelopeTruncated, recordSelfHealTrace, repairReportEnvelopeLocally } from "@/lib/ai-self-heal";
import { localISODate } from "@/lib/followups";
import { accumulateTokens, createAgentTextJoiner, isFatalGenericStderr, killMsForKind, noOutputError, timeoutMessage } from "@/lib/run-cli-support.mjs";
import { spawnHeadlessCli } from "@/lib/spawn-cli.mjs";
import { careerOpsRoot, readMemory, findReportFile, readReport, readInbox, readScanDates, readLanguageConfig } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { dataFolderMissingMessage, unsafeDataRootMessage } from "@/lib/core/data-root.mjs";
import { resolvePdfPaths, type PdfPaths } from "@/lib/pdf-paths.mjs";
import { renderAndMarkPdf, writeCvHtml, pdfRunOutcome } from "@/lib/pdf-render.mjs";
import { materializeTailoredCv, withSharedPdfPath } from "@/lib/cv-from-json.mjs";
import { saveBuiltCv } from "@/lib/pdf-run-save.mjs";
import { createCvEnvelopeFilter, parseCvEnvelope } from "@/lib/cv-envelope.mjs";
import { createReportEnvelopeFilter, parseReportEnvelope } from "@/lib/report-envelope.mjs";
import { persistEvaluation, evaluateRunOutcome, evaluationOutcomeEvent, extractJobDescriptionSection, isMissingJobDescriptionSection } from "@/lib/report-persist.mjs";
import { buildPrompt, isShellSafeCompanyName } from "@/lib/run-prompts.mjs";
import { isTruncatedJd, prefetchJd } from "@/lib/jd-prefetch.mjs";
import { isLocalInput, isWorkerReadLocalCapture, readLocalJd } from "@/lib/jd-local.mjs";
import { runCoreCli } from "@/lib/core-cli";
import { parseCoverRequest } from "@/lib/cover-brief.mjs";
import { capabilitiesFor } from "@/lib/worker-capabilities.mjs";
import { fencingReport, isCliAllowedForCapabilities } from "@/lib/cli-fencing.mjs";
import { claudeCliArgs } from "@/lib/claude-invocation.mjs";
import { resolveCvTemplate, resolveUserTemplatesDir } from "@/lib/core/cv-template.mjs";
import { getProfilePath, profileRef } from "@/lib/core/profile-path.mjs";
import { readPageFormatSetting, resolveRenderPageFormat, type PageFormatSetting } from "@/lib/core/page-format.mjs";
import { acquireTrackerWrite, releaseTrackerWrite } from "@/lib/core/run-registry";
import { createRunFinalizer } from "@/lib/run-finalizer.mjs";
import { readJsonObject } from "@/lib/json-body";
import { writeEvaluationInstructions } from "@/lib/evaluation-instructions-file.mjs";
import { spillOversizedPrompt } from "@/lib/oversized-prompt.mjs";
import { parseEvaluationOptions, selectedEvaluationInstructions } from "@/lib/evaluation-options.mjs";
import { preparePromptWithPipeline } from "@/lib/ai-pipeline-runtime";
import { verifyGroundingAgainstSource } from "@/lib/ai-pipeline";
import { finishActiveJobIfRunning, recordActiveJobEvent, sanitizeActiveJobId, startActiveJob } from "@/lib/active-jobs-store";
import { resolvePipelineCvReference, sanitizePipelineId } from "@/lib/pipeline-cv-ref";
import { pdfText } from "@/lib/cv/pdf-text.mjs";
import { extractReportTailoringBrief } from "@/lib/pdf-report-brief.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 800;

const MAX_BODY_BYTES = 4 * 1024 * 1024;

function carryOverPipelineArtifacts(rootDir: string, fromId: string | null | undefined, toNum: string) {
  if (!fromId || !toNum) return;
  const oldRaw = String(fromId).replace(/[^0-9]/g, "");
  const newRaw = String(toNum).replace(/[^0-9]/g, "");
  if (!oldRaw || !newRaw) return;
  const oldCandidates = Array.from(new Set([oldRaw, String(Number(oldRaw)), oldRaw.padStart(3, "0")]));
  const newTargets = Array.from(new Set([newRaw, String(Number(newRaw))]));
  try {
    const studioDir = path.join(rootDir, ".career-ops-web", "cv-studio");
    for (const oc of oldCandidates) {
      const src = path.join(studioDir, `${oc}.json`);
      if (fs.existsSync(src)) {
        fs.mkdirSync(studioDir, { recursive: true });
        for (const nt of newTargets) {
          const dst = path.join(studioDir, `${nt}.json`);
          if (src !== dst && !fs.existsSync(dst)) fs.copyFileSync(src, dst);
        }
        break;
      }
    }
  } catch {}
  try {
    const recDir = path.join(rootDir, "reports", ".applied-recs");
    for (const oc of oldCandidates) {
      const src = path.join(recDir, `${oc}.json`);
      if (fs.existsSync(src)) {
        fs.mkdirSync(recDir, { recursive: true });
        for (const nt of newTargets) {
          const dst = path.join(recDir, `${nt}.json`);
          if (src !== dst && !fs.existsSync(dst)) fs.copyFileSync(src, dst);
        }
        break;
      }
    }
  } catch {}
  try {
    const idxPath = path.join(rootDir, "data", "pdf-index.tsv");
    if (fs.existsSync(idxPath)) {
      const raw = fs.readFileSync(idxPath, "utf8");
      const lines = raw.split(/\r?\n/);
      const oldSet = new Set(oldCandidates.map((x) => x.replace(/^0+/, "") || "0"));
      const newKey = String(Number(newRaw));
      const alreadyHasNew = lines.some((l) => {
        const first = (l.split("\t")[0] || "").trim().replace(/^0+/, "") || "0";
        return l.trim() && first === newKey;
      });
      if (!alreadyHasNew) {
        const matchLine = [...lines].reverse().find((l) => {
          const first = (l.split("\t")[0] || "").trim().replace(/^0+/, "") || "0";
          return l.trim() && oldSet.has(first);
        });
        if (matchLine) {
          const cols = matchLine.split("\t");
          cols[0] = newKey;
          const updated = raw.trimEnd() + "\n" + cols.join("\t") + "\n";
          fs.writeFileSync(idxPath, updated, "utf8");
        }
      }
    }
  } catch {}
}

async function _POSTImpl(req: Request, actorUsername = "local") {
  const body = await readJsonObject<{ jobId?: string; pipelineId?: string; cvSource?: string; kind?: string; input?: string; cliId?: string; brief?: unknown; evaluationSections?: unknown; ats?: unknown; aiProvider?: string; aiModel?: string; overrideGate?: boolean; extraInstruction?: string; presetId?: string; promptId?: string }>(req, { maxBytes: MAX_BODY_BYTES });
  if (!body) return new Response(JSON.stringify({ error: "bad json" }), { status: 400 });
  const { jobId: rawJobId, pipelineId: rawPipelineId, cvSource: requestedCvSource, kind = "evaluate", input, cliId: requestedCliId, brief, aiProvider, aiModel, overrideGate, extraInstruction } = body;
  const trackedJobId = sanitizeActiveJobId(rawJobId);
  const pipelineInputMatch = typeof input === "string" ? input.trim().match(/^pipeline:(\d+)$/i) : null;
  const isPipelinePlaceholderInput = Boolean(pipelineInputMatch);
  const effectivePipelineId = sanitizePipelineId(rawPipelineId) ?? sanitizePipelineId(pipelineInputMatch?.[1] ?? "") ?? ((kind === "pdf" || kind === "cover") ? sanitizePipelineId(input) : null);
  const evaluation = kind === "evaluate" ? parseEvaluationOptions(body.evaluationSections) : undefined;
  if (evaluation && !evaluation.ok) return Response.json({ error: evaluation.error }, { status: 400 });
  if (!input || !requestedCliId) {
    return new Response(JSON.stringify({ error: "input and cliId required" }), { status: 400 });
  }
  let userData: string;
  try {
    userData = careerOpsRoot();
  } catch (err) {
    const unsafe = unsafeDataRootMessage(err);
    if (!unsafe) throw err;
    return new Response(JSON.stringify({ error: unsafe }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (!fs.existsSync(userData)) {
    return new Response(JSON.stringify({ error: dataFolderMissingMessage(userData) }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
  const masterCfg = await loadMasterConfig();
  const allowLocal = masterCfg.enableLocalAiEngine !== false;
  const allowDirect = masterCfg.enableDirectAiApi !== false;
  const childEnv = userChildEnv(process.env);
  const resolved = allowLocal && requestedCliId !== "direct-api" ? resolveCliOrFallback(requestedCliId) : null;
  const useDirectAi = allowDirect && !resolved && hasConfiguredAiKey(childEnv);
  if (!resolved && !useDirectAi) {
    const errPayload = !allowLocal
      ? { error: "Local AI Engine tidak tersedia saat ini. Silakan atur API Key pada menu AI & Usage untuk menggunakan Direct AI API." }
      : cliUnavailableError(requestedCliId);
    return new Response(JSON.stringify(errPayload), {
      status: !allowLocal ? 400 : 404,
      headers: { "Content-Type": "application/json" },
    });
  }
  const capabilities = capabilitiesFor(kind);
  if (resolved && !isCliAllowedForCapabilities(resolved.spec.id, capabilities, kind)) {
    const cliId = resolved.spec.id;
    const error = capabilities.writes
      ? `CLI '${cliId}' cannot run write-capable worker '${kind}' without a verified permission adapter.`
      : `CLI '${cliId}' cannot run worker '${kind}': it cannot be kept from running shell commands.`;
    return new Response(
      JSON.stringify({ error }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }
  const spec = resolved?.spec;
  const binPath = resolved?.binPath ?? "";
  const cliId = spec?.id ?? "direct-api";
  const substitution = resolved ? cliSubstitutionNotice(resolved) : null;

  const lang = readLanguageConfig();
  const needsScript: Record<string, string> = { evaluate: lang.evalModeFile, "fix-portal": "verify-portals.mjs", pdf: "generate-pdf.mjs", cover: "modes/cover.md" };
  const required = needsScript[kind];

  const codeRoot = resolveCodeRoot(process.cwd(), process.env);

  const requiredPath = required
    ? path.join(/* turbopackIgnore: true */ codeRoot, required)
    : "";
  if (required && !fs.existsSync(/* turbopackIgnore: true */ requiredPath)) {
    return new Response(
      JSON.stringify({
        error: `This needs a complete career-ops checkout (${required}). The career-ops code checkout is incomplete - point CAREER_OPS_CODE_ROOT at a full checkout.`,
      }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  let evaluationInstructions: string | null = null;
  if (evaluation?.ok && !evaluation.full) {
    try {

      const root = codeRoot;
      evaluationInstructions = selectedEvaluationInstructions({
        mode: fs.readFileSync(/* turbopackIgnore: true */ requiredPath, "utf8"),
        canonicalMode: fs.readFileSync(/* turbopackIgnore: true */ path.join(root, "modes/oferta.md"), "utf8"),
        shared: fs.readFileSync(/* turbopackIgnore: true */ path.join(root, "modes/_shared.md"), "utf8"),
        batch: fs.readFileSync(/* turbopackIgnore: true */ path.join(root, "batch/batch-prompt.md"), "utf8"),
        sections: evaluation.sections,
      });
    } catch (error) {
      console.error("[career-ops] Failed to load focused evaluation instructions:", error);
      return Response.json({ error: "Could not load the selected evaluation instructions. No AI run was started." }, { status: 422 });
    }
  }

  if (kind === "fix-portal" && !isShellSafeCompanyName(input)) {
    return new Response(
      JSON.stringify({ error: "That company name has characters I can't safely pass to the portal checker - rename it in portals.yml first." }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  if ((kind === "evaluate" || kind === "pdf" || kind === "cover") && !fs.existsSync(path.join(careerOpsRoot(), "cv.md"))) {
    return new Response(
      JSON.stringify({ error: "Add your CV first so I can score this against you - drop it on the home page." }),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const localJd = kind === "evaluate" && isLocalInput(input) && !isWorkerReadLocalCapture(input) ? readLocalJd(careerOpsRoot(), input) : null;
  if (localJd && !localJd.ok) {
    return Response.json({ error: localJd.error }, { status: 400 });
  }

  if (localJd && isTruncatedJd(localJd.text)) {
    return Response.json({ error: "This job description says it was cut short (it contains \"[Job description truncated here:\"), so it was not scored. Paste the whole posting and try again. No AI run was started." }, { status: 422 });
  }

  const today = localISODate();

  let pdfPaths: PdfPaths | undefined;
  if (kind === "pdf") {
    const pathsResult = resolvePdfPaths(input, today, careerOpsRoot(), findReportFile);
    if (!pathsResult.ok) {
      return new Response(JSON.stringify({ error: pathsResult.error }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    pdfPaths = pathsResult.paths;
  }

  const coverRequest = kind === "cover" ? parseCoverRequest({ input, brief, root: careerOpsRoot(), findReportFile }) : undefined;
  if (coverRequest && !coverRequest.ok) {
    return new Response(JSON.stringify({ error: coverRequest.error }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const postedAt =
    kind === "evaluate"
      ? readInbox().find((j) => j.url === input)?.postedAt ?? readScanDates().get(input)
      : undefined;

  const dataRoot = kind === "pdf" ? careerOpsRoot() : undefined;

  const cvTemplate = dataRoot
    ? await resolveCvTemplate(codeRoot, dataRoot)
    : undefined;

  const userTemplatesDir = dataRoot
    ? await resolveUserTemplatesDir(codeRoot, dataRoot)
    : undefined;

  const pageFormat: PageFormatSetting | undefined = dataRoot
    ? await readPageFormatSetting(codeRoot, getProfilePath(dataRoot))
    : undefined;

  const writeToken = kind === "evaluate" || kind === "pdf" ? acquireTrackerWrite() : null;
  const prefetchStartedAt = Date.now();
  let child;
  let instructionFile: ReturnType<typeof writeEvaluationInstructions> | undefined;
  let spill: ReturnType<typeof spillOversizedPrompt> | undefined;
  let fallbackJdToPreserve: string | undefined;
  try {

    const prefetch = kind === "evaluate" && !localJd && !isPipelinePlaceholderInput ? await prefetchJd(input, runCoreCli, trackedJobId ? undefined : req.signal) : null;

    if (!trackedJobId && req.signal.aborted) {
      if (writeToken !== null) releaseTrackerWrite(writeToken);
      return new Response(null, { status: 499 });
    }

    if (isTruncatedJd(prefetch?.text)) {
      if (writeToken !== null) releaseTrackerWrite(writeToken);
      return Response.json({ error: "This posting is longer than the platform can read in full, so it was not scored. Evaluate it from your agent CLI with the job text pasted in (for example /career-ops, then paste the posting). No AI run was started." }, { status: 422 });
    }
    const previousReportContent =
      kind === "evaluate" && !localJd && !prefetch?.text && effectivePipelineId
        ? (readReport(effectivePipelineId)?.content ?? "")
        : "";
    const previousJdSection = previousReportContent ? extractJobDescriptionSection(previousReportContent) : null;
    const hasUsablePreviousJd = Boolean(previousJdSection?.body && !isMissingJobDescriptionSection(previousJdSection.body));
    const fallbackReportText = previousReportContent ? previousReportContent.slice(0, 12000) : "";
    fallbackJdToPreserve = hasUsablePreviousJd ? previousJdSection?.full : undefined;
    const prefetchedJd = prefetch?.text ?? (
      hasUsablePreviousJd && previousJdSection
        ? previousJdSection.body
        : (fallbackReportText
          ? `Previous evaluation report (URL was unavailable or empty; re-evaluate using this report's Job Description & context together with the selected reference CV):\n\n${fallbackReportText}`
          : null)
    );
    const closedEvidence = prefetch?.closedEvidence ?? null;
    if (evaluationInstructions) {
      instructionFile = writeEvaluationInstructions(careerOpsRoot(), evaluationInstructions);
    }
    let evaluationTailoringBrief = "";
    if (kind === "pdf" && pdfPaths?.reportFile) {
      try {
        const reportFull = path.isAbsolute(pdfPaths.reportFile) ? pdfPaths.reportFile : path.join(careerOpsRoot(), pdfPaths.reportFile);
        if (fs.existsSync(reportFull)) {
          evaluationTailoringBrief = extractReportTailoringBrief(fs.readFileSync(reportFull, "utf8"));
        }
      } catch {}
    }
    const prompt = buildPrompt({
      kind,
      input,
      memory: readMemory(),
      today,
      postedAt,
      lang,
      cvTemplate,
      userTemplatesDir,
      pageFormat,

      codeRoot,
      reportFile: pdfPaths?.reportFile ?? (coverRequest?.ok ? coverRequest.reportFile : undefined),
      coverBrief: coverRequest?.ok ? coverRequest.brief : undefined,
      profile: profileRef(careerOpsRoot()),
      evaluationInstructions: instructionFile?.reference,
      prefetchedJd,
      closedEvidence,
      localJd: localJd?.ok ? { reference: localJd.reference, text: localJd.text } : null,
    }) + (kind === "evaluate" && overrideGate === true
      ? "\n\nOVERRIDE GATE: The user has reviewed the conditions and explicitly confirmed to continue this evaluation anyway. If the input includes --- JOB DESCRIPTION (PROVIDED BY USER) --- or --- USER DECISION ---, use that provided JD or decision directly without failing on URL fetch. Do NOT emit <<evaluation-gate>> or stop for confirmation. Produce the complete <<report-md>> evaluation report with a numeric score (0-5) and Machine Summary."
      : "") + (evaluationTailoringBrief
      ? `\n\n${evaluationTailoringBrief}`
      : "") + (typeof extraInstruction === "string" && extraInstruction.trim()
      ? `\n\n--- USER CONFIRMATION / INSTRUCTION ---\n${extraInstruction.trim()}`
      : "");

    if (useDirectAi) {
      instructionFile?.cleanup();
      const readOpt = (p: string | undefined) => {
        if (!p) return "";
        try {
          const full = path.isAbsolute(p) ? p : path.join(careerOpsRoot(), p);
          if (fs.existsSync(full)) return fs.readFileSync(full, "utf8");
          const codeFull = path.join(codeRoot, p);
          if (fs.existsSync(codeFull)) return fs.readFileSync(codeFull, "utf8");
        } catch {}
        return "";
      };
      const cvMdText = readOpt(path.join(careerOpsRoot(), "cv.md"));
      const resolvedCv = await resolvePipelineCvReference({
        root: careerOpsRoot(),
        kind,
        pipelineId: effectivePipelineId,
        reportNum: pdfPaths?.reportNum ?? effectivePipelineId,
        requestedSource: requestedCvSource,
        cvMdText,
        extractPdfText: pdfText,
      });
      const cvText = resolvedCv.text;
      if (kind === "pdf" && !cvText.trim()) {
        if (writeToken !== null) releaseTrackerWrite(writeToken);
        return Response.json({ error: "cv.md belum tersedia. Upload atau isi CV Anda terlebih dahulu sebelum membuat tailored CV PDF." }, { status: 400 });
      }
      const profileText = readOpt(getProfilePath(careerOpsRoot()));
      const modeText = evaluationInstructions || readOpt(required);
      const reportText = readOpt(pdfPaths?.reportFile ?? (coverRequest?.ok ? coverRequest.reportFile : undefined)) || fallbackReportText;
      const evalSchema = kind === "evaluate" ? `--- DIRECT AI EVALUATION OUTPUT RULES ---
${overrideGate === true ? "OVERRIDE GATE: The user confirmed to continue despite conditions. Emit the complete evaluation report in <<report-md>> with a numeric score (0-5) and Machine Summary; do NOT emit <<evaluation-gate>>." : "Always emit the complete evaluation report (even if score is low or Skip) whenever JD content is available, unless it hits a hard gate (blacklist, posting_closed, jd_unavailable). Direct AI API mode has NO shell/CLI environment, so NEVER emit <<evaluation-gate>> or refuse to evaluate because a CLI posting integrity guard cannot be run."}
Put <<report-md>> alone on the first line of the report and <</report-md>> alone on the last line.
Include a markdown title (# Evaluation: Company - Role), **Score:** X/5, **Decision:** Apply | Consider | Research first | Skip, Blocks A-G, ## Verdict (lead), ## Job Description (archived verbatim), and end with ## Machine Summary containing a YAML fence with exact keys:
company, role, score, legitimacy_tier, archetype, final_decision, hard_stops, soft_gaps, top_strengths, risk_level, confidence, work_auth, next_action, advertised_comp, posting_location.` : "";
      const pdfSchema = kind === "pdf" ? `--- DIRECT AI PDF OUTPUT RULES ---
Source ALL candidate facts, experience, education, tools, skills, and contact details strictly from --- CV (${resolvedCv.label}) --- (the active reference CV). NEVER invent companies, roles, dates, or add tools/skills from the job description that are not in cv.md.
Output ONLY the <<cv-json ...>> opening line, one valid JSON object matching the CV Input Schema, and <</cv-json>> alone on the final line.
Every item in "experience" MUST be an object with non-empty "company", "role", "dates", "location", and "bullets" (copied accurately from cv.md, newest-first). Do NOT rename "role" to "title" or omit "role"/"dates"/"company". "competencies" and "interests" MUST be arrays of short strings (e.g. ["Cloud Architecture", "Kubernetes"]), NEVER objects.
Do NOT output prose explanations, markdown commentary, or raw HTML before or after the envelope.
Actively tailor and rewrite the description bullets of EVERY experience entry from cv.md (and put the most JD-relevant bullets first) so each role directly aligns with the target job description using only truthful facts, metrics, and tools from cv.md. Keep bullet points concise and punchy so the complete JSON fits cleanly in one response and always ends with <</cv-json>>.` : "";
      let appliedRecsBlock = "";
      if (kind === "evaluate" && effectivePipelineId) {
        try {
          const safeN = String(effectivePipelineId).replace(/[^0-9]/g, "");
          if (safeN) {
            const appliedPath = path.join(careerOpsRoot(), "reports", ".applied-recs", `${safeN}.json`);
            if (fs.existsSync(appliedPath)) {
              const appliedList = JSON.parse(fs.readFileSync(appliedPath, "utf8"));
              if (Array.isArray(appliedList) && appliedList.length > 0) {
                appliedRecsBlock = `--- APPLIED CV STUDIO RECOMMENDATIONS (already applied to the tailored CV) ---\n${appliedList.map((a: { section?: string; issue?: string; suggestion?: string }) => `- [${a.section || "Umum"}] ${a.suggestion || a.issue || ""}`).join("\n")}\n\nWhen re-evaluating, verify these applied improvements against the Job Description and updated CV. Update match ratings (B) Match with CV), score (0-5), and clearly state in Verdict/Decision whether the application is now best-to-apply (Apply) or what gaps still remain.`;
              }
            }
          }
        } catch {}
      }
      const contextBlocks = [
        cvText ? `--- CV (${resolvedCv.label}) ---\n${cvText}` : "",
        profileText ? `--- PROFILE ---\n${profileText}` : "",
        modeText ? `--- MODE INSTRUCTIONS ---\n${modeText}` : "",
        reportText ? `--- EXISTING REPORT ---\n${reportText}` : "",
        appliedRecsBlock,
        evaluationTailoringBrief,
        evalSchema,
        pdfSchema,
      ].filter(Boolean).join("\n\n");
      const baseDirectPrompt = `${prompt}\n\n--- INLINED WORKSPACE CONTEXT (you have no filesystem tools; use the context below directly) ---\n${contextBlocks}`;
      const runSlot = kind === "pdf" ? "tailored_cv" : kind === "cover" ? "cover_letter" : "job_evaluate";
      const prepared = await preparePromptWithPipeline({
        username: actorUsername,
        slot: runSlot,
        rawPrompt: baseDirectPrompt,
        untrustedText: input,
        presetIdOverride: typeof body.presetId === "string" ? body.presetId : undefined,
        templateIdOverride: typeof body.promptId === "string" ? body.promptId : undefined,
      });
      if (prepared.guardrailBlocked) {
        if (writeToken !== null) releaseTrackerWrite(writeToken);
        return Response.json({ error: prepared.guardrailReason || "Input diblokir oleh Guardrails." }, { status: 400 });
      }
      const directPrompt = prepared.prompt;
      const enc = new TextEncoder();
      if (trackedJobId) startActiveJob(actorUsername, trackedJobId, { kind, input });
      const directStream = new ReadableStream<Uint8Array>({
        async start(controller) {
          let streamClosed = false;
          const send = (obj: unknown) => {
            if (trackedJobId) recordActiveJobEvent(actorUsername, trackedJobId, obj);
            if (streamClosed) return;
            try { controller.enqueue(enc.encode(JSON.stringify(obj) + "\n")); } catch { streamClosed = true; }
          };
          const closeStream = () => {
            if (trackedJobId) finishActiveJobIfRunning(actorUsername, trackedJobId);
            if (writeToken !== null) releaseTrackerWrite(writeToken);
            if (!streamClosed) {
              streamClosed = true;
              try { controller.close(); } catch {}
            }
          };
          const cvFilter = kind === "pdf" ? createCvEnvelopeFilter() : null;
          const reportFilter = kind === "evaluate" ? createReportEnvelopeFilter() : null;
          let evaluationText = "";
          const sendAgentText = (text: string) => {
            if (kind === "evaluate") evaluationText += text;
            const filter = cvFilter ?? reportFilter;
            const visible = filter ? filter.push(text) : text;
            if (visible) send({ type: "text", text: visible });
          };
          try {
              const selfHealCfg = await getSelfHealConfig();
            const reqId = req.headers.get("x-request-id") || undefined;
            const reqIp = getClientIpFromRequest(req);
            let activeModelOverride = typeof aiModel === "string" ? aiModel : undefined;
            let activePrompt = directPrompt;
            let reply = "";
            let usage: { totalTokens?: number; costUsd?: number | null } = { totalTokens: 0, costUsd: null };
            let callAttempt = 0;
            send({ type: "status", label: "Running via Direct AI API..." });
            const heartbeat = setInterval(() => {
              if (streamClosed) return;
              try { controller.enqueue(enc.encode(JSON.stringify({ type: "ping" }) + "\n")); } catch { streamClosed = true; }
            }, 15_000);
            try {
            while (true) {
              try {
                const res = await callDirectAiWithUsage(activePrompt, childEnv, {
                  providerOverride: typeof aiProvider === "string" ? aiProvider : undefined,
                  modelOverride: activeModelOverride,
                  maxTokens: kind === "pdf" || kind === "evaluate" ? 16384 : undefined,
                  temperature: prepared.preset.temperature,
                });
                reply = res.text;
                usage = res.usage;
                break;
              } catch (aiErr) {
                const cls = classifyAiError(aiErr, selfHealCfg);
                if (!cls.retryable || callAttempt >= selfHealCfg.maxAttempts) {
                  await recordSelfHealTrace({
                    requestId: reqId,
                    ip: reqIp,
                    username: actorUsername,
                    path: "/api/run",
                    error: aiErr,
                    selfHeal: {
                      category: cls.category,
                      attempt: callAttempt,
                      maxAttempts: selfHealCfg.maxAttempts,
                      plannedAction: cls.plannedAction,
                      appliedAction: "Stopped after reaching safety brake or non-retryable error.",
                      outcome: "failed",
                      model: activeModelOverride || null,
                      fallbackModel: selfHealCfg.fallbackModel || null,
                      feature: `run:${kind}`,
                    },
                  });
                  throw aiErr;
                }
                callAttempt += 1;
                const usedFallback = cls.strategy === "fallback_model" && selfHealCfg.fallbackModel && activeModelOverride !== selfHealCfg.fallbackModel;
                if (usedFallback) activeModelOverride = selfHealCfg.fallbackModel;
                if (cls.strategy === "trim_context" && activePrompt.length > 16000) {
                  activePrompt = activePrompt.slice(0, 12000) + "\n\n[Context trimmed automatically by AI Self-Healing]";
                }
                const waitMs = cls.strategy === "retry_backoff" ? computeBackoffMs(selfHealCfg.baseBackoffMs, callAttempt) : 0;
                const appliedAction = usedFallback
                  ? `Switch to fallback model ${selfHealCfg.fallbackModel} (attempt ${callAttempt}/${selfHealCfg.maxAttempts})`
                  : waitMs > 0
                    ? `Retry after ${waitMs}ms backoff (attempt ${callAttempt}/${selfHealCfg.maxAttempts})`
                    : `Retry with adjusted prompt (attempt ${callAttempt}/${selfHealCfg.maxAttempts})`;
                send({ type: "status", label: `Self-healing (${cls.category}): ${cls.plannedAction} [${callAttempt}/${selfHealCfg.maxAttempts}]` });
                await recordSelfHealTrace({
                  requestId: reqId,
                  ip: reqIp,
                  username: actorUsername,
                  path: "/api/run",
                  error: aiErr,
                  selfHeal: {
                    category: cls.category,
                    attempt: callAttempt,
                    maxAttempts: selfHealCfg.maxAttempts,
                    plannedAction: cls.plannedAction,
                    appliedAction,
                    outcome: usedFallback ? "fallback" : "retrying",
                    model: activeModelOverride || null,
                    fallbackModel: selfHealCfg.fallbackModel || null,
                    feature: `run:${kind}`,
                  },
                });
                if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
              }
            }
            } finally {
              clearInterval(heartbeat);
            }
            let totalTokens = usage.totalTokens || 0;
            let totalCostUsd = usage.costUsd ?? null;
            sendAgentText(reply);
            if (kind === "evaluate") {
              const tail = reportFilter?.flush();
              if (tail) send({ type: "text", text: tail });
              let envelope = reportFilter?.result();
              if (envelope && !envelope.ok) {
                const locallyRepaired = repairReportEnvelopeLocally(reply);
                if (locallyRepaired) {
                  const wrapped = parseReportEnvelope(locallyRepaired);
                  if (wrapped.ok) {
                    envelope = wrapped;
                    await recordSelfHealTrace({
                      requestId: reqId,
                      ip: reqIp,
                      username: actorUsername,
                      path: "/api/run",
                      error: new Error(envelope.ok ? "Report envelope repaired locally." : "Report envelope"),
                      selfHeal: {
                        category: "truncated_envelope",
                        attempt: 1,
                        maxAttempts: selfHealCfg.maxAttempts,
                        plannedAction: "Perbaikan lokal tag <<report-md>> / <</report-md>> tanpa memanggil ulang AI.",
                        appliedAction: "Envelope <<report-md>> berhasil ditutup dan dipulihkan secara lokal.",
                        outcome: "recovered",
                        model: activeModelOverride || null,
                        fallbackModel: selfHealCfg.fallbackModel || null,
                        feature: "run:evaluate",
                      },
                    });
                    send({ type: "status", label: "Self-healing lokal berhasil: envelope laporan dilengkapi otomatis." });
                  }
                }
              }
              let healAttempt = 0;
              let latestReply = reply;
              while (envelope && !envelope.ok && healAttempt < selfHealCfg.maxAttempts) {
                const truncated = isReportEnvelopeTruncated(latestReply, envelope.error);
                const gateRefusal = isGateRefusalOutput(latestReply);
                const cls = classifyAiError(truncated ? "The <<report-md>> envelope was never closed - the report output is incomplete." : envelope.error, selfHealCfg);
                if (!cls.retryable) break;
                healAttempt += 1;
                const switchFallback = !truncated && healAttempt >= 2 && Boolean(selfHealCfg.fallbackModel) && activeModelOverride !== selfHealCfg.fallbackModel;
                if (switchFallback) activeModelOverride = selfHealCfg.fallbackModel;
                const planned = gateRefusal
                  ? "Melewati guard CLI di mode Direct AI dan meminta AI langsung menghasilkan laporan <<report-md>>."
                  : truncated
                    ? "Meminta AI melanjutkan/melengkapi evaluasi dan menutup tag <</report-md>>."
                    : switchFallback
                      ? `Beralih ke fallback model (${selfHealCfg.fallbackModel}) dan meminta ulang format <<report-md>>.`
                      : cls.plannedAction;
                send({ type: "status", label: `Self-healing (${cls.category}): ${planned} [${healAttempt}/${selfHealCfg.maxAttempts}]` });
                const repairPrompt = truncated && !gateRefusal
                  ? buildReportContinuationPrompt(directPrompt, latestReply)
                  : buildReportRepairPrompt(directPrompt, latestReply, envelope.error);
                try {
                  const repairRes = await callDirectAiWithUsage(repairPrompt, childEnv, {
                    providerOverride: typeof aiProvider === "string" ? aiProvider : undefined,
                    modelOverride: activeModelOverride,
                    maxTokens: 16384,
                    temperature: prepared.preset.temperature,
                  });
                  totalTokens += repairRes.usage.totalTokens || 0;
                  if (repairRes.usage.costUsd !== null && repairRes.usage.costUsd !== undefined) {
                    totalCostUsd = (totalCostUsd ?? 0) + repairRes.usage.costUsd;
                  }
                  latestReply = repairRes.text;
                  let candidate = parseReportEnvelope(latestReply);
                  if (!candidate.ok && /^#\s/m.test(latestReply) && /##\s*Machine Summary/i.test(latestReply)) {
                    const wrapped = parseReportEnvelope(`<<report-md>>\n${latestReply.trim()}\n<</report-md>>`);
                    if (wrapped.ok) candidate = wrapped;
                  }
                  const recovered = candidate.ok;
                  await recordSelfHealTrace({
                    requestId: reqId,
                    ip: reqIp,
                    username: actorUsername,
                    path: "/api/run",
                    error: new Error(envelope.error),
                    selfHeal: {
                      category: cls.category,
                      attempt: healAttempt,
                      maxAttempts: selfHealCfg.maxAttempts,
                      plannedAction: planned,
                      appliedAction: recovered ? "Envelope <<report-md>> recovered completely." : `Continuation attempt ${healAttempt} still incomplete.`,
                      outcome: recovered ? "recovered" : (healAttempt >= selfHealCfg.maxAttempts ? "failed" : "retrying"),
                      model: activeModelOverride || null,
                      fallbackModel: selfHealCfg.fallbackModel || null,
                      feature: "run:evaluate",
                    },
                  });
                  if (recovered) {
                    envelope = candidate;
                    send({ type: "status", label: "Self-healing berhasil: laporan evaluasi lengkap." });
                    break;
                  }
                  envelope = candidate;
                } catch (repairErr) {
                  await recordSelfHealTrace({
                    requestId: reqId,
                    ip: reqIp,
                    username: actorUsername,
                    path: "/api/run",
                    error: repairErr,
                    selfHeal: {
                      category: cls.category,
                      attempt: healAttempt,
                      maxAttempts: selfHealCfg.maxAttempts,
                      plannedAction: planned,
                      appliedAction: "Continuation request failed with exception.",
                      outcome: "failed",
                      model: activeModelOverride || null,
                      fallbackModel: selfHealCfg.fallbackModel || null,
                      feature: "run:evaluate",
                    },
                  });
                  break;
                }
              }
              const outcome = evaluateRunOutcome({ envelope, noOutputMessage: latestReply ? null : "Empty response from AI", sawError: false, cleanExit: true, text: latestReply || evaluationText });
              if (!outcome.ok) {
                const event = evaluationOutcomeEvent(outcome, { tokens: 0, costUsd: null });
                if (event) send(event);
              } else if (envelope?.ok) {
                send({ type: "status", label: "Saving report..." });
                const saved = await persistEvaluation({
                  spawnFn: spawn,
                  execPath: process.execPath,
                  root: careerOpsRoot(),
                  coreRoot: resolveCodeRoot(process.cwd(), process.env),
                  markdown: envelope.markdown,
                  url: input,
                  today,
                  postedAt,
                  evaluationSections: evaluation?.ok ? evaluation.sections : undefined,
                  fallbackJdSection: fallbackJdToPreserve,
                });
                if (!saved.ok) {
                  send({ type: "error", msg: saved.error.slice(0, 1500) });
                } else {
                  carryOverPipelineArtifacts(careerOpsRoot(), effectivePipelineId, saved.num);
                  for (const w of saved.warnings) {
                    const trimmed = w.trim();
                    if (!trimmed) continue;
                    send({ type: "text", text: `${/^(?:⚠️|ℹ️)/.test(trimmed) ? trimmed : `⚠️ ${trimmed}`}\n` });
                  }
                  await syncUserFilesWithU3(actorUsername, { force: true }).catch(() => undefined);
                  const reportN = Number(saved.num);
                  send(Number.isFinite(reportN) ? { type: "done", tokens: totalTokens, costUsd: totalCostUsd, reportN } : { type: "done", tokens: totalTokens, costUsd: totalCostUsd });
                }
              }
            } else if (kind === "pdf" && pdfPaths) {
              const tail = cvFilter?.flush();
              if (tail) send({ type: "text", text: tail });
              let envelope = cvFilter?.result();
              if (envelope && !envelope.ok) {
                const trimmedReply = reply.trim();
                const closedCandidate = parseCvEnvelope(`${trimmedReply.replace(/\n```\s*$/, "")}\n<</cv-json>>`);
                if (closedCandidate.ok) {
                  envelope = closedCandidate;
                } else {
                  const firstBrace = trimmedReply.indexOf("{");
                  const lastBrace = trimmedReply.lastIndexOf("}");
                  if (firstBrace !== -1 && lastBrace > firstBrace) {
                    const wrappedCandidate = parseCvEnvelope(`<<cv-json>>\n${trimmedReply.slice(firstBrace, lastBrace + 1)}\n<</cv-json>>`);
                    if (wrappedCandidate.ok) envelope = wrappedCandidate;
                  }
                }
                if (!envelope.ok && trimmedReply) {
                  send({ type: "status", label: "CV output incomplete, regenerating complete JSON..." });
                  const repairPrompt = `${directPrompt}\n\n--- PREVIOUS OUTPUT WAS INCOMPLETE (${envelope.error}) ---\nEmit a complete, concise, valid JSON object inside <<cv-json format="a4">> (or letter for US/Canada) and ALWAYS end with <</cv-json>> on its own final line. Shorten bullet counts slightly if needed so the JSON is never truncated.`;
                  const retryRes = await callDirectAiWithUsage(repairPrompt, childEnv, {
                    providerOverride: typeof aiProvider === "string" ? aiProvider : undefined,
                    modelOverride: typeof aiModel === "string" ? aiModel : undefined,
                    maxTokens: 16384,
                  });
                  totalTokens += retryRes.usage.totalTokens || 0;
                  if (retryRes.usage.costUsd !== null) {
                    totalCostUsd = (totalCostUsd ?? 0) + retryRes.usage.costUsd;
                  }
                  const retryTrimmed = retryRes.text.trim();
                  let retried = parseCvEnvelope(retryRes.text);
                  if (!retried.ok) {
                    const retryClosed = parseCvEnvelope(`${retryTrimmed.replace(/\n```\s*$/, "")}\n<</cv-json>>`);
                    if (retryClosed.ok) retried = retryClosed;
                  }
                  if (!retried.ok) {
                    const fb = retryTrimmed.indexOf("{");
                    const lb = retryTrimmed.lastIndexOf("}");
                    if (fb !== -1 && lb > fb) {
                      const retryWrapped = parseCvEnvelope(`<<cv-json>>\n${retryTrimmed.slice(fb, lb + 1)}\n<</cv-json>>`);
                      if (retryWrapped.ok) retried = retryWrapped;
                    }
                  }
                  if (retried.ok) envelope = retried;
                }
              }
              const outcome = pdfRunOutcome({ envelope, noOutputMessage: reply ? null : "Empty response from AI", sawError: false, cleanExit: true, hasPaths: true });
              if (!outcome.ok || !envelope?.ok) {
                send({ type: "error", msg: outcome.ok ? "No CV envelope returned." : outcome.message });
              } else {
                if (prepared.preset.enableGroundingCheck && cvText) {
                  const grounding = verifyGroundingAgainstSource(JSON.stringify(envelope.payload ?? {}), cvText, profileText);
                  if (grounding.unverifiedTerms.length > 0) {
                    send({ type: "text", text: `⚠️ Grounding check (${grounding.groundedScore}/100): ${grounding.unverifiedTerms.slice(0, 3).join(", ")}\n` });
                  }
                }
                for (const w of envelope.warnings) send({ type: "text", text: `⚠️ ${w}\n` });
                await withSharedPdfPath(pdfPaths.html, async () => {
                  let scratchDir = "";
                  try {
                    const sheet = await resolveRenderPageFormat(codeRoot, { setting: pageFormat?.setting ?? null, declared: envelope.format, country: envelope.country });
                    for (const w of sheet.warnings) send({ type: "text", text: `⚠️ ${w}\n` });
                    let latestEnvelope = envelope;
                    const parseRepairedEnvelope = (raw: string) => {
                      const trimmed = raw.trim();
                      let parsed = parseCvEnvelope(raw);
                      if (!parsed.ok) {
                        const closed = parseCvEnvelope(`${trimmed.replace(/\n```\s*$/, "")}\n<</cv-json>>`);
                        if (closed.ok) parsed = closed;
                      }
                      if (!parsed.ok) {
                        const fb = trimmed.indexOf("{");
                        const lb = trimmed.lastIndexOf("}");
                        if (fb !== -1 && lb > fb) {
                          const wrapped = parseCvEnvelope(`<<cv-json format="${sheet.format}">>\n${trimmed.slice(fb, lb + 1)}\n<</cv-json>>`);
                          if (wrapped.ok) parsed = wrapped;
                        }
                      }
                      return parsed;
                    };
                    await saveBuiltCv({
                      build: async () => {
                        let built = await materializeTailoredCv({
                          envelope: { ...latestEnvelope, format: sheet.format },
                          coreRoot: resolveCodeRoot(process.cwd(), process.env),
                          dataRoot: careerOpsRoot(),
                          cvTemplate,
                          userTemplatesDir,
                          reportFile: pdfPaths.reportFile,
                          htmlPath: pdfPaths.html,
                          finalPdf: pdfPaths.finalPdf,
                          ats: body.ats === true,
                        });
                        if (!built.ok && cvText) {
                          send({ type: "status", label: "Adjusting CV JSON against uploaded CV..." });
                          const fixPrompt = `${directPrompt}\n\n--- VALIDATION ERROR TO FIX ---\n${built.error}\n\n--- PREVIOUS PAYLOAD ---\n${JSON.stringify(latestEnvelope.payload ?? {}).slice(0, 6000)}\n\nFix the JSON so it strictly sources every experience entry (with non-empty "company", "role", and "dates") from --- CV (cv.md) --- and resolves the error above. Emit ONLY <<cv-json format="${sheet.format}">>, the valid JSON object, and <</cv-json>>.`;
                          const fixRes = await callDirectAiWithUsage(fixPrompt, childEnv, {
                            providerOverride: typeof aiProvider === "string" ? aiProvider : undefined,
                            modelOverride: typeof aiModel === "string" ? aiModel : undefined,
                            maxTokens: 16384,
                          });
                          totalTokens += fixRes.usage.totalTokens || 0;
                          if (fixRes.usage.costUsd !== null) {
                            totalCostUsd = (totalCostUsd ?? 0) + fixRes.usage.costUsd;
                          }
                          const fixedEnv = parseRepairedEnvelope(fixRes.text);
                          if (fixedEnv.ok) {
                            latestEnvelope = fixedEnv;
                            built = await materializeTailoredCv({
                              envelope: { ...latestEnvelope, format: sheet.format },
                              coreRoot: resolveCodeRoot(process.cwd(), process.env),
                              dataRoot: careerOpsRoot(),
                              cvTemplate,
                              userTemplatesDir,
                              reportFile: pdfPaths.reportFile,
                              htmlPath: pdfPaths.html,
                              finalPdf: pdfPaths.finalPdf,
                              ats: body.ats === true,
                            });
                          }
                        }
                        if (built.ok && built.scratchDir) scratchDir = built.scratchDir;
                        return built;
                      },
                      isClosed: () => streamClosed,
                      onError: (error) => send({ type: "error", msg: error.slice(0, 200) }),
                      onWarnings: (ws) => { for (const w of ws) send({ type: "text", text: `⚠️ ${w}\n` }); },
                      save: (built) => writeCvHtml({ pdfPaths, html: built.html }).ok,
                      render: async (built) => {
                        let r = await renderAndMarkPdf({
                          spawnFn: spawn,
                          execPath: process.execPath,
                          coreRoot: resolveCodeRoot(process.cwd(), process.env),
                          dataRoot: careerOpsRoot(),
                          pdfPaths,
                          format: sheet.format,
                          reportNum: pdfPaths.reportNum,
                          ats: built.ats,
                        });
                        if (r.kind === "render-failed" && cvText && /allowed maximum is|fact check|locked section/i.test(r.error)) {
                          send({ type: "status", label: "Adjusting CV length & facts for PDF render..." });
                          const renderFixPrompt = `${directPrompt}\n\n--- PDF RENDER ERROR TO FIX ---\n${r.error}\n\n--- PREVIOUS PAYLOAD ---\n${JSON.stringify(latestEnvelope.payload ?? {}).slice(0, 6000)}\n\nFix the JSON to resolve the PDF render error above (condense bullet points if it exceeded the page limit, and keep all claims strictly grounded in cv.md). Emit ONLY <<cv-json format="${sheet.format}">>, the valid JSON object, and <</cv-json>>.`;
                          const rfRes = await callDirectAiWithUsage(renderFixPrompt, childEnv, {
                            providerOverride: typeof aiProvider === "string" ? aiProvider : undefined,
                            modelOverride: typeof aiModel === "string" ? aiModel : undefined,
                            maxTokens: 16384,
                          });
                          totalTokens += rfRes.usage.totalTokens || 0;
                          if (rfRes.usage.costUsd !== null) {
                            totalCostUsd = (totalCostUsd ?? 0) + rfRes.usage.costUsd;
                          }
                          const rfEnv = parseRepairedEnvelope(rfRes.text);
                          if (rfEnv.ok) {
                            const rebuilt = await materializeTailoredCv({
                              envelope: { ...rfEnv, format: sheet.format },
                              coreRoot: resolveCodeRoot(process.cwd(), process.env),
                              dataRoot: careerOpsRoot(),
                              cvTemplate,
                              userTemplatesDir,
                              reportFile: pdfPaths.reportFile,
                              htmlPath: pdfPaths.html,
                              finalPdf: pdfPaths.finalPdf,
                              ats: body.ats === true,
                            });
                            if (rebuilt.ok) {
                              if (rebuilt.scratchDir) {
                                if (scratchDir) try { fs.rmSync(scratchDir, { recursive: true, force: true }); } catch {}
                                scratchDir = rebuilt.scratchDir;
                              }
                              if (writeCvHtml({ pdfPaths, html: rebuilt.html }).ok) {
                                r = await renderAndMarkPdf({
                                  spawnFn: spawn,
                                  execPath: process.execPath,
                                  coreRoot: resolveCodeRoot(process.cwd(), process.env),
                                  dataRoot: careerOpsRoot(),
                                  pdfPaths,
                                  format: sheet.format,
                                  reportNum: pdfPaths.reportNum,
                                  ats: rebuilt.ats,
                                });
                              }
                            }
                          }
                        }
                        if (r.kind === "render-failed") send({ type: "error", msg: r.error.slice(0, 1500) });
                        else send({ type: "done", tokens: totalTokens, costUsd: totalCostUsd });
                      },
                    });
                  } finally {
                    if (scratchDir) try { fs.rmSync(scratchDir, { recursive: true, force: true }); } catch {}
                  }
                });
              }
            } else {
              send({ type: "done", tokens: totalTokens, costUsd: totalCostUsd });
            }
          } catch (err) {
            send({ type: "error", msg: err instanceof Error ? err.message : "Direct AI request failed" });
          } finally {
            closeStream();
          }
        },
        cancel() {
          if (!trackedJobId && writeToken !== null) releaseTrackerWrite(writeToken);
        },
      });
      return new Response(directStream, {
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
      });
    }


    const isClaude = cliId === "claude";

    const buildArgs = (p: string) =>
      isClaude
        ? claudeCliArgs({ kind, prompt: p, codeRoot: path.resolve(codeRoot) === path.resolve(careerOpsRoot()) ? undefined : codeRoot })
        : (spec!.streamArgs ?? spec!.args)(p);

    spill = spillOversizedPrompt({
      prompt,
      buildArgs,
      binPath,
      fencing: { cliId, capabilities },
      root: careerOpsRoot(),
    });
    child = spawnHeadlessCli(
      binPath,
      spill.args,
      { cwd: careerOpsRoot(), env: childEnv },
      { cliId, capabilities },
    );
    if (instructionFile) child.once("close", instructionFile.cleanup);
    if (spill.cleanup) child.once("close", spill.cleanup);
  } catch (e) {
    instructionFile?.cleanup();
    spill?.cleanup?.();

    if (writeToken !== null) releaseTrackerWrite(writeToken);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "failed to start the CLI" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  const enc = new TextEncoder();

  let closed = false;
  let killer: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  let pdfRenderPromise: Promise<void> | null = null;
  let evaluatePersistPromise: Promise<void> | null = null;

  const activeUser = getActiveUserContext();
  const finishRun = createRunFinalizer(child, () => {
    if (writeToken !== null) releaseTrackerWrite(writeToken);
    if (activeUser) void syncUserFilesWithU3(activeUser.username, { force: true });
  });
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let buf = "";
      let emittedText = false;

      let sawError = false;
      let stderrBuf = "";

      const isFatalStderr = spec!.stderrIsFatal ?? isFatalGenericStderr;

      let stderrErrorSnippet: string | null = null;
      const flagStderrLine = (line: string) => {
        if (stderrErrorSnippet || !line.trim() || !isFatalStderr(line)) return;
        stderrErrorSnippet = line.trim().slice(0, 200);
      };
      let lastTokens = 0;
      let lastCostUsd: number | null = null;

      const killMs = Math.max(killMsForKind(kind) - (Date.now() - prefetchStartedAt), 60_000);

      let killedByTimeout = false;
      killer = setTimeout(() => {
        killedByTimeout = true;
        try { child.kill("SIGTERM"); } catch {  }
      }, killMs);
      if (trackedJobId) startActiveJob(actorUsername, trackedJobId, { kind, input });
      const send = (obj: unknown) => {
        if (trackedJobId) recordActiveJobEvent(actorUsername, trackedJobId, obj);
        if (closed) return;
        try {
          controller.enqueue(enc.encode(JSON.stringify(obj) + "\n"));
        } catch {

          closed = true;
          if (heartbeat) clearInterval(heartbeat);
        }
      };

      const fencing = fencingReport({ cliId, cliName: spec!.name, capabilities: capabilitiesFor(kind) });
      if (fencing.notice) send({ type: "status", label: fencing.notice });
      if (substitution) send({ type: "status", label: substitution });

      heartbeat = setInterval(() => send({ type: "keepalive" }), 10_000);
      const close = () => {
        if (trackedJobId) finishActiveJobIfRunning(actorUsername, trackedJobId);
        finishRun();
        if (!closed) {
          closed = true;
          if (heartbeat) clearInterval(heartbeat);
          if (killer) clearTimeout(killer);
          try { controller.close(); } catch {  }
        }
      };

      const cvFilter = kind === "pdf" ? createCvEnvelopeFilter() : null;
      const reportFilter = kind === "evaluate" ? createReportEnvelopeFilter() : null;

      let evaluationText = "";

      const sendAgentText = (text: string) => {
        if (kind === "evaluate") evaluationText += text;
        const filter = cvFilter ?? reportFilter;
        const visible = filter ? filter.push(text) : text;
        if (visible) send({ type: "text", text: visible });
      };
      
      const sendWarnings = (warnings: string[]) => {
        for (const w of warnings) send({ type: "text", text: `⚠️ ${w}\n` });
      };
      
      const saveCv = (paths: PdfPaths, cv: { html: string }) => {
        const written = writeCvHtml({ pdfPaths: paths, html: cv.html });
        if (!written.ok) send({ type: "error", msg: written.error.slice(0, 200) });
        return written.ok;
      };

      const joinAgentText = createAgentTextJoiner();
      const processParsedLine = (line: string) => {
        if (!spec!.parseEvent) return;
        const ev = spec!.parseEvent(line);
        const text = joinAgentText(ev);
        if (text) {
          emittedText = true;

          sendAgentText(text);
        }
        if (ev?.tool) send({ type: "tool", name: ev.tool });
        if (ev?.status) send({ type: "status", label: ev.status });

        lastTokens = accumulateTokens(lastTokens, ev);
        if (typeof ev?.costUsd === "number") lastCostUsd = ev.costUsd;
        if (ev?.error) {
          sawError = true;
          send({ type: "error", msg: ev.error.slice(0, 200) });
        }
      };

      child.stdout.on("data", (chunk: string) => {
        if (closed) return;
        if (!spec!.parseEvent) {
          emittedText = true;
          sendAgentText(chunk);
          return;
        }
        buf += chunk;
        let nl: number;
        while ((nl = buf.indexOf("\n")) !== -1) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (line) processParsedLine(line);
        }
      });
      child.stderr.on("data", (chunk: string) => {

        stderrBuf += chunk;
        let nl;
        while ((nl = stderrBuf.indexOf("\n")) !== -1) {
          const line = stderrBuf.slice(0, nl);
          stderrBuf = stderrBuf.slice(nl + 1);
          flagStderrLine(line);
        }
      });

      const persistEval = async (markdown: string) => {
        send({ type: "status", label: "Saving report…" });
        try {
          const result = await persistEvaluation({
            spawnFn: spawn,
            execPath: process.execPath,
            root: careerOpsRoot(),
            coreRoot: resolveCodeRoot(process.cwd(), process.env),
            markdown,
            url: input,
            today,
            postedAt,
            evaluationSections: evaluation?.ok ? evaluation.sections : undefined,
            fallbackJdSection: fallbackJdToPreserve,
          });
          if (!result.ok) {
            send({ type: "error", msg: result.error.slice(0, 1500) });
            return;
          }
          carryOverPipelineArtifacts(careerOpsRoot(), effectivePipelineId, result.num);
          sendWarnings(result.warnings);
          if (activeUser) await syncUserFilesWithU3(activeUser.username, { force: true }).catch(() => undefined);
          const reportN = Number(result.num);
          if (Number.isFinite(reportN)) {
            send({ type: "done", tokens: lastTokens, costUsd: lastCostUsd, reportN });
          } else {
            send({ type: "done", tokens: lastTokens, costUsd: lastCostUsd });
          }
        } catch (e) {
          send({ type: "error", msg: `Evaluation persist crashed unexpectedly: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200) });
        } finally {
          close();
        }
      };
      const renderPdf = async (paths: PdfPaths, format: "letter" | "a4", ats?: { html: string; finalPdf: string } | null) => {
        send({ type: "status", label: "Rendering PDF…" });
        try {
          const result = await renderAndMarkPdf({
            spawnFn: spawn,
            execPath: process.execPath,
            coreRoot: resolveCodeRoot(process.cwd(), process.env),
            dataRoot: careerOpsRoot(),
            pdfPaths: paths,
            format,
            reportNum: paths.reportNum,
            ats,
          });
          if (result.kind === "render-failed") {
            send({ type: "error", msg: result.error.slice(0, 1500) });
            return;
          }

          sendWarnings(result.warnings);
          send({ type: "done", tokens: lastTokens, costUsd: lastCostUsd });
        } catch (e) {
          send({ type: "error", msg: `PDF rendering crashed unexpectedly: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200) });
        } finally {
          close();
        }
      };

      child.on("error", (e) => { send({ type: "error", msg: e.message }); close(); });
      child.on("close", (code) => {

        if (stderrBuf) { flagStderrLine(stderrBuf); stderrBuf = ""; }

        if (closed) return close();

        if (killedByTimeout) {
          send({
            type: "error",
            msg: timeoutMessage(killMsForKind(kind), kind),
          });
          return close();
        }

        const trailing = buf.trim();
        if (trailing) {
          buf = "";
          processParsedLine(trailing);
        }
        const cleanExit = code === 0;

        const noOutputMessage = (): string | null =>
          noOutputError({ emittedText, sawError, cleanExit, stderrSnippet: stderrErrorSnippet });

        if (kind === "pdf") {

          const tail = cvFilter?.flush();
          if (tail) send({ type: "text", text: tail });

          const envelope = cvFilter?.result();
          const outcome = pdfRunOutcome({
            envelope,
            noOutputMessage: noOutputMessage(),
            sawError,
            cleanExit,
            hasPaths: pdfPaths !== undefined,
          });
          if (!outcome.ok) {
            send({ type: "error", msg: outcome.message });
          } else if (!pdfPaths || envelope?.ok !== true) {

            send({ type: "error", msg: "Internal error: the pdf run passed its gate with no CV to save - please report this." });
          } else {
            sendWarnings(envelope.warnings);

            pdfRenderPromise = withSharedPdfPath(pdfPaths.html, async () => {
              let scratchDir = "";
              try {

                const sheet = await resolveRenderPageFormat(codeRoot, {
                  setting: pageFormat?.setting ?? null,
                  declared: envelope.format,
                  country: envelope.country,
                });
                sendWarnings(sheet.warnings);
                await saveBuiltCv({
                  build: async () => {
                    const built = await materializeTailoredCv({
                      envelope: { ...envelope, format: sheet.format },
                      coreRoot: resolveCodeRoot(process.cwd(), process.env),
                      dataRoot: careerOpsRoot(),
                      cvTemplate,
                      userTemplatesDir,
                      reportFile: pdfPaths.reportFile,
                      htmlPath: pdfPaths.html,
                      finalPdf: pdfPaths.finalPdf,
                      ats: body.ats === true,
                    });
                    if (built.ok && built.scratchDir) scratchDir = built.scratchDir;
                    return built;
                  },
                  isClosed: () => closed,
                  onError: (error) => send({ type: "error", msg: error.slice(0, 200) }),
                  onWarnings: sendWarnings,
                  save: (built) => saveCv(pdfPaths, { html: built.html }),
                  render: (built) => renderPdf(pdfPaths, sheet.format, built.ats),
                });
              } catch (e) {
                send({ type: "error", msg: `PDF rendering crashed unexpectedly: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200) });
              } finally {

                try {
                  if (scratchDir) fs.rmSync(scratchDir, { recursive: true, force: true });
                } catch {

                } finally {
                  close();
                }
              }
            });
            return;
          }
          return close();
        }

        if (kind === "evaluate") {
          const tail = reportFilter?.flush();
          if (tail) send({ type: "text", text: tail });
          const envelope = reportFilter?.result();
          const outcome = evaluateRunOutcome({
            envelope,
            noOutputMessage: noOutputMessage(),
            sawError,
            cleanExit,
            text: evaluationText,
          });
          if (!outcome.ok) {
            const event = evaluationOutcomeEvent(outcome, { tokens: lastTokens, costUsd: lastCostUsd });
            if (event) send(event);
          } else if (envelope?.ok !== true) {
            send({ type: "error", msg: "Internal error: the evaluate run passed its gate with no report to save - please report this." });
          } else {
            evaluatePersistPromise = persistEval(envelope.markdown);
            return;
          }
          return close();
        }

        const baseErr = noOutputMessage();
        if (baseErr) {
          send({ type: "error", msg: baseErr });
        } else if (!cleanExit || sawError) {

          const detail = !sawError && stderrErrorSnippet ? ` (${stderrErrorSnippet})` : "";
          send({ type: "error", msg: `This run hit an error before finishing, so it isn't recorded as a confident result - re-run it to verify.${detail}`.slice(0, 200) });
        } else {
          send({ type: "done", tokens: lastTokens, costUsd: lastCostUsd });
        }
        close();
      });
    },
    cancel() {
      closed = true;
      if (heartbeat) clearInterval(heartbeat);
      if (trackedJobId) return;
      if (killer) clearTimeout(killer);
      try { child.kill("SIGTERM"); } catch {  }
      const followup = pdfRenderPromise ?? evaluatePersistPromise;
      if (followup) {

        followup.finally(finishRun);
      } else {
        finishRun();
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

export async function POST(req: NextRequest) {
  return withApiAuth(req, (actor) => _POSTImpl(req as any, actor?.username || "local"));
}
