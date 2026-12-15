import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { loadMasterConfig } from "@/lib/auth-rbac";
import { callDirectAiWithUsage, hasConfiguredAiKey } from "@/lib/direct-ai";
import { preparePromptWithPipeline } from "@/lib/ai-pipeline-runtime";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { resolveCli } from "@/lib/clis";
import { userChildEnv, careerOpsRoot, rootScript, findReportFile, readMemory } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { readJsonObject } from "@/lib/json-body";
import { buildAnswerPrompt } from "@/lib/apply/answer-prompt.mjs";
import { runPlanner, type PlannerField } from "@/lib/apply/planner";
import { toAnswers } from "@/lib/apply/planner-answers.mjs";
import { buildSaveFromCurrent, buildSavePayload, mayReplaceSection } from "@/lib/apply/answers-snapshot.mjs";
import { readAnswersSection } from "@/lib/apply/answers-read.mjs";
import { MAX_ANSWERS_BODY_BYTES, sanitizeQuestions, wordCapFrom, type Question } from "@/lib/apply/questions.mjs";
import { isSensitiveQuestion } from "@/lib/apply/sensitive-questions.mjs";
import { extractJsonObject } from "@/lib/extract-json-object.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 320;

type Stored = {
  
  present: boolean;
  
  readable: boolean;
  date: string;
  state: string;
  freeText: Question[];
  source?: "saved" | "block-h";
  
  rest: { selections: unknown[]; fieldValues: unknown[]; files: unknown[] };
};

const EMPTY_REST = { selections: [], fieldValues: [], files: [] };

const UNREADABLE_SECTION =
  "this report already has an Application Answers section that could not be read, and saving replaces the whole section. Update application-answers.mjs in your career-ops checkout, then try again.";

const SECTION_CHANGED =
  "the Application Answers section on this report changed or became unreadable while you worked, and saving replaces the whole section. Reload the page, then try again.";

async function loadCore(): Promise<Record<string, Function> | null> {
  const core = path.join(resolveCodeRoot(process.cwd(), process.env), "application-answers.mjs");
  return import(/* webpackIgnore: true */ pathToFileURL(core).href).catch(() => null);
}

async function readStored(file: string): Promise<Stored> {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {

    return { present: true, readable: false, date: "", state: "", freeText: [], rest: EMPTY_REST };
  }

  const mod = await loadCore();
  return readAnswersSection(mod, text) as Stored;
}

function writeStored(file: string, snapshot: ReturnType<typeof buildSavePayload>): Promise<{ ok: boolean; error?: string }> {
  const { state } = snapshot;
  const payload = JSON.stringify(snapshot);
  const tmp = path.join(os.tmpdir(), `co-answers-${process.pid}-${randomUUID()}.json`);
  fs.writeFileSync(tmp, payload);
  return new Promise((resolve) => {

    execFile(
      process.execPath,
      [rootScript("application-answers"), "--report", file, "--input", tmp, "--state", state],
      { cwd: resolveCodeRoot(process.cwd(), process.env), timeout: 20_000, windowsHide: true },
      (err, _out, stderr) => {
        try {
          fs.unlinkSync(tmp);
        } catch {
          
        }
        if (err) resolve({ ok: false, error: (stderr || err.message).slice(0, 200) });
        else resolve({ ok: true });
      },
    );
  });
}

async function _GETImpl(req: Request) {
  const n = new URL(req.url).searchParams.get("n")?.trim() ?? "";
  if (!n) return Response.json({ error: "a report number is required" }, { status: 400 });

  const file = findReportFile(n);
  if (!file) return Response.json({ error: `no report found for #${n}` }, { status: 404 });
  const { rest: _rest, readable: _readable, ...stored } = await readStored(file);
  return Response.json(stored);
}

async function _POSTImpl(req: Request, actorUsername = "local") {
  const body = await readJsonObject<{ n?: string; questions?: unknown; draft?: boolean; cliId?: string; state?: string; presetId?: string; promptId?: string }>(req, { maxBytes: MAX_ANSWERS_BODY_BYTES });
  if (!body) return Response.json({ error: "bad json" }, { status: 400 });

  const n = String(body.n ?? "").trim();
  if (!n) return Response.json({ error: "a report number is required" }, { status: 400 });
  const file = findReportFile(n);
  if (!file) return Response.json({ error: `no report found for #${n}` }, { status: 404 });

  const questions = sanitizeQuestions(body.questions);
  if (questions.length === 0) return Response.json({ error: "add at least one question" }, { status: 400 });

  const stored = await readStored(file);
  if (!mayReplaceSection(stored)) {
    return Response.json({ error: UNREADABLE_SECTION }, { status: 409 });
  }
  const save = async (qs: Question[]) => {
    const planned = await buildSaveFromCurrent({
      readCurrent: () => readStored(file),
      questions: qs,
      state: body.state,
    });
    if (planned.conflict || !planned.payload) {
      return { ok: false as const, conflict: true as const };
    }
    const written = await writeStored(file, planned.payload);
    return { ...written, conflict: false as const };
  };

  if (!body.draft) {
    const saved = await save(questions);
    if (saved.conflict) return Response.json({ error: SECTION_CHANGED }, { status: 409 });
    if (!saved.ok) return Response.json({ error: `could not save: ${saved.error}` }, { status: 500 });
    return Response.json({ ok: true, questions, drafted: 0 });
  }

  const masterCfg = await loadMasterConfig();
  const allowLocal = masterCfg.enableLocalAiEngine !== false;
  const allowDirect = masterCfg.enableDirectAiApi !== false;
  const cliId = String(body.cliId ?? "").trim();
  const resolved = allowLocal && cliId && cliId !== "direct-api" ? resolveCli(cliId) : null;
  const childEnv = userChildEnv(process.env);
  const useDirectAi = allowDirect && !resolved && hasConfiguredAiKey(childEnv);
  if (!resolved && !useDirectAi) {
    return Response.json(
      {
        error: !allowLocal
          ? "Local AI Engine dinonaktifkan oleh Administrator. Silakan atur API Key di AI & Usage."
          : cliId
            ? `CLI '${cliId}' not found on this machine`
            : "no CLI selected to draft with",
      },
      { status: 400 },
    );
  }

  const blank = questions.filter((q) => !q.answer.trim());

  const todo = blank.filter((q) => !isSensitiveQuestion(q.question)).map((q, i) => ({ q, id: `q${i}` }));
  if (todo.length === 0) {
    const saved = await save(questions);
    if (saved.conflict) return Response.json({ error: SECTION_CHANGED }, { status: 409 });
    if (!saved.ok) return Response.json({ error: `could not save: ${saved.error}` }, { status: 500 });
    return Response.json({
      ok: true,
      questions,
      drafted: 0,
      note:
        blank.length > todo.length
          ? "left blank on purpose: legal, visa, work authorization, salary and demographic questions are yours to answer"
          : "every question already had an answer",
    });
  }

  const title = path.basename(file).replace(/^\d+-/, "").replace(/-\d{4}-\d{2}-\d{2}\.md$/, "").replace(/-/g, " ");

  const fields: PlannerField[] = todo.map(({ q, id }) => ({
    id,
    type: "textarea",
    label: q.question,
    required: false,
    maxWords: wordCapFrom(q.question),
  }));

  const t0 = Date.now();
  const logPath = path.join(careerOpsRoot(), ".career-ops-web", "answers.log");
  const log = (m: string) => {
    try {
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      fs.appendFileSync(logPath, `${new Date().toISOString()} [+${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}\n`);
    } catch {
      
    }
  };

  const memText = readMemory().trim();
  const rawAnswerPrompt = buildAnswerPrompt({ title, fields, memory: memText });
  const prepared = await preparePromptWithPipeline({
    username: actorUsername,
    slot: "form_answers",
    rawPrompt: rawAnswerPrompt,
    untrustedText: title,
    variables: {
      title,
      fields: fields.map((f) => f.label).join("\n"),
      memory: memText,
    },
    presetIdOverride: typeof body.presetId === "string" ? body.presetId : undefined,
    templateIdOverride: typeof body.promptId === "string" ? body.promptId : undefined,
  });
  if (prepared.guardrailBlocked) {
    return Response.json({ error: prepared.guardrailReason || "Input diblokir oleh Guardrails." }, { status: 400 });
  }

  let rawOutput = "";
  let truncated = false;
  if (useDirectAi) {
    try {
      const res = await callDirectAiWithUsage(prepared.prompt, childEnv, {
        temperature: prepared.preset.temperature,
      });
      rawOutput = res.text;
    } catch (err) {
      return Response.json(
        { error: err instanceof Error ? err.message : "Direct AI API gagal membuat draf jawaban" },
        { status: 500 },
      );
    }
  } else {
    const run = await runPlanner({
      cliId,
      spec: resolved!.spec,
      binPath: resolved!.binPath,
      prompt: prepared.prompt,
      fieldCount: fields.length,
      cwd: careerOpsRoot(),
      t0,
      log,
    });
    if (!run.buf.trim()) {
      return Response.json(
        { error: run.signal ? "the planner was killed before answering" : "the planner produced no output" },
        { status: 500 },
      );
    }
    rawOutput = run.buf;
  }

  const extracted = extractJsonObject(rawOutput);
  const obj = extracted.obj;
  truncated = extracted.truncated;
  if (!obj) return Response.json({ error: "could not read the planner's answer" }, { status: 500 });
  const answers = toAnswers(obj);

  const drafts = new Map<Question, string>();
  for (const { q, id } of todo) {

    if (isSensitiveQuestion(q.question)) continue;
    const answer = answers[id];

    if (!answer || answer.needs_confirmation || !answer.value.trim()) continue;
    drafts.set(q, answer.value);
  }

  const merged = questions.map((q) => {
    const draft = drafts.get(q);
    return draft === undefined ? q : { ...q, answer: draft };
  });
  const drafted = drafts.size;

  const saved = await save(merged);
  if (saved.conflict) return Response.json({ error: SECTION_CHANGED }, { status: 409 });
  if (!saved.ok) return Response.json({ error: `drafted, but could not save: ${saved.error}` }, { status: 500 });
  return Response.json({
    ok: true,
    questions: merged.map((q) => ({ ...q, maxWords: wordCapFrom(q.question) })),
    drafted,
    truncated,
  });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl(req as any));
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, (actor) => _POSTImpl(req as any, actor?.username || "local"));
}
