
import path from "node:path";
import fs from "node:fs";
import { slugify } from "./pdf-paths.mjs";
import { setInboxSkip } from "./inbox-skip.mjs";
import { isJdRef } from "./jd-source.mjs";
import { parseEvaluationOptions } from "./evaluation-options.mjs";
import { machineSummarySection } from "./machine-summary-section.mjs";
import { classifyEvaluationGate, evaluationGateConflictsWithReport } from "./evaluation-gate.mjs";
import { APPLY_LINE } from "./report-sections.mjs";

const ISO_DATE_RE = /^20\d{2}-\d{2}-\d{2}$/;
const YAML_FENCE = /^##\s*Machine Summary\s*\n+```(?:yaml|yml)?\s*\n([\s\S]*?)\n```/i;
const TITLE_RE = /^#\s+Evaluation:\s+(.+?)\s+(?:-|--|–|-)\s+(.+)$/m;

export function evaluateRunOutcome({ envelope, noOutputMessage, sawError, cleanExit, text }) {
  if (noOutputMessage) return { ok: false, message: noOutputMessage };
  if (cleanExit && !sawError && envelope?.ok === true && evaluationGateConflictsWithReport(text)) {
    return { ok: false, message: "The evaluation returned both a report and a confirmation stop, so nothing was saved. Review the output before running it again." };
  }

  if (cleanExit && !sawError && envelope?.ok === false
      && envelope.error === "The agent emitted no <<report-md>> envelope, so there is no report to save.") {
    const stopped = classifyEvaluationGate(text);
    if (stopped) return { ok: false, gated: true, ...stopped };
  }

  if (envelope?.ok === false && cleanExit && !sawError
      && envelope.error === "The agent emitted no <<report-md>> envelope, so there is no report to save.") {
    return {
      ok: false,
      message: "This evaluation didn't produce a report, so it isn't in your tracker. To see why, read the steps listed above and the Output section below. If the agent could not read the posting, paste the job text or give the employer's link, then run it again. Running it unchanged will most likely stop the same way.",
    };
  }
  if (envelope?.ok !== true || !cleanExit || sawError) {
    const why = envelope && envelope.ok === false ? ` (${envelope.error})` : "";
    return {
      ok: false,
      message: `This evaluation didn't produce a report to save, so it isn't in your tracker - re-run it to verify.${why}`,
    };
  }
  return { ok: true };
}

export function evaluationOutcomeEvent(outcome, { tokens, costUsd } = {}) {
  if (outcome.ok) return null;
  if (outcome.gated) return { type: "gated", reason: outcome.reason, message: outcome.message, confirmationRequired: outcome.confirmationRequired, tokens, costUsd };
  return { type: "error", msg: outcome.message };
}

export function yamlScalar(block, key) {
  const m = String(block ?? "").match(new RegExp(`^${key}:\\s*(.*)$`, "m"));
  if (!m) return null;
  let v = m[1].trim();
  if (!v || v === "null" || v === "~") return null;
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1);
  }
  return v.trim() || null;
}

export function formatScore(raw) {
  const s = String(raw ?? "").trim();
  const m = s.match(/^(\d+(?:\.\d+)?)(?:\/5)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n < 0 || n > 5) return null;
  return `${oneDecimalScore(n)}/5`;
}

function oneDecimalScore(n) {
  const rounded = n.toFixed(1);
  if (n < APPLY_LINE && Number(rounded) >= APPLY_LINE) {
    return (Math.floor(n * 10) / 10).toFixed(1);
  }
  return rounded;
}

const TSV_BREAK = /[\t\r\n]/;

function tsvUnsafe(value) {
  return typeof value === "string" && TSV_BREAK.test(value);
}

export function parseReportMeta(markdown) {
  const fence = machineSummarySection(markdown).match(YAML_FENCE)?.[1] ?? "";
  const title = String(markdown ?? "").match(TITLE_RE);
  const company = yamlScalar(fence, "company") || title?.[1]?.trim() || null;
  const role = yamlScalar(fence, "role") || title?.[2]?.trim() || null;
  const score = formatScore(yamlScalar(fence, "score"));
  const via = yamlScalar(fence, "via");
  if (!company || !role) {
    return { ok: false, error: "The report's Machine Summary is missing company or role, so the tracker row cannot be built." };
  }
  if (!score) {
    return { ok: false, error: "The report's Machine Summary is missing a numeric score, so the tracker row cannot be built." };
  }
  for (const [field, value] of [["company", company], ["role", role], ["score", score], ["via", via]]) {
    if (tsvUnsafe(value)) {
      return { ok: false, error: `The report's Machine Summary has a tab or newline in ${field}, so the tracker row cannot be built.` };
    }
  }
  return { ok: true, company, role, score, via };
}

export function reportSlug(company, via) {
  if (company === "?") {
    const agency = via ? slugify(via) : "";
    return agency ? `confidential-${agency}` : "confidential";
  }
  return slugify(company) || "company";
}

const ADDITION_LABELS = ["num", "date", "company", "role", "status", "score", "pdf", "report", "notes"];

export function trackerTsvLine({ num, today, company, role, score, reportFile, notes, via, url }) {
  const labels = [...ADDITION_LABELS];
  const fields = [
    num, today, company, role, "Evaluated", score, "❌",
    `[${num}](reports/${reportFile})`, notes,
  ];
  if (via) {
    labels.push("via");
    fields.push(via);
  }
  if (url) {
    labels.push("url");
    fields.push(url);
  }
  return `${labels.join("\t")}\n${fields.join("\t")}\n`;
}

function spawnScript({ spawnFn, execPath, root, cwd = root, script, args = [], input = null }) {
  return new Promise((resolve) => {

    const child = spawnFn(execPath, [path.join(root, script), ...args], { cwd, windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => { stdout += d.toString(); });
    child.stderr?.on("data", (d) => { stderr += d.toString(); });
    child.on("close", (code) => resolve({ ok: code === 0, stdout: stdout.trim(), stderr: stderr.trim() }));
    child.on("error", (e) => resolve({ ok: false, stdout: "", stderr: `${script} failed to start: ${e.message}` }));
    if (input != null) {
      child.stdin?.write(input);
      child.stdin?.end();
    }
  });
}

export async function persistEvaluation({ spawnFn, execPath, root, coreRoot = root, markdown, url, today, postedAt, evaluationSections = undefined }) {
  const evaluation = parseEvaluationOptions(evaluationSections);
  if (!evaluation.ok) return { ok: false, error: evaluation.error };
  if (!evaluation.full) {

    const scope = evaluation.sections.join(", ") || "fit score only";

    const bodyStart = markdown.search(/^##\s|^---\s*$/m);
    const cut = bodyStart < 0 ? markdown.length : bodyStart;
    const header = markdown.slice(0, cut)
      .replace(/^\*\*Evaluation scope:\*\*[^\n]*\n?/gmi, "")
      .replace(/^(# .+)$/m, `$1\n\n**Evaluation scope:** Focused - ${scope}.`);
    markdown = header + markdown.slice(cut);
  }
  if (!ISO_DATE_RE.test(String(today ?? ""))) {
    return { ok: false, error: `Invalid evaluation date "${today}" - expected YYYY-MM-DD.` };
  }
  const meta = parseReportMeta(markdown);
  if (!meta.ok) return meta;

  const reserved = await spawnScript({
    spawnFn, execPath, root: coreRoot, cwd: root, script: "reserve-report-num.mjs",
  });
  if (!reserved.ok) {
    return { ok: false, error: `Could not reserve a report number: ${reserved.stderr || "reserve-report-num.mjs failed"}.` };
  }
  const num = reserved.stdout.trim();
  if (!/^\d{3,}$/.test(num)) {
    return { ok: false, error: `reserve-report-num.mjs returned an unusable number: "${num}".` };
  }

  const release = () => spawnScript({
    spawnFn, execPath, root: coreRoot, cwd: root, script: "reserve-report-num.mjs", args: ["--release", num],
  });

  let released = false;
  const finish = async (error) => {
    if (!released) {
      released = true;
      const releasedResult = await release();
      if (!releasedResult.ok) {
        const releaseError = `The report reservation ${num} was not released: ${releasedResult.stderr || "reserve-report-num.mjs --release failed"}.`;
        if (error) return { ok: false, error: `${error} ${releaseError}` };
        return { ok: false, error: `The report was saved but the sentinel was not released. ${releaseError}` };
      }
    }
    if (error) return { ok: false, error };
    return null;
  };

  if (tsvUnsafe(String(url ?? ""))) {
    return finish("The posting URL has a tab or newline, so the tracker row cannot be built.");
  }

  const slug = reportSlug(meta.company, meta.via);
  const reportFile = `${num}-${slug}-${today}.md`;

  if (path.basename(reportFile) !== reportFile || reportFile.includes("..")) {
    return finish(`Refusing to write report "${reportFile}" - the filename is not a single path segment.`);
  }

  const reportsDir = path.join(root, "reports");
  const additionsDir = path.join(root, "batch", "tracker-additions");
  const reportPath = path.join(reportsDir, reportFile);
  const tsvPath = path.join(additionsDir, `${num}-${slug}.tsv`);
  if (path.dirname(reportPath) !== reportsDir || path.dirname(tsvPath) !== additionsDir) {
    return finish("Refusing to persist outside reports/ or batch/tracker-additions/.");
  }

  const postingUrl = /^https?:\/\//i.test(String(url ?? "")) ? String(url) : "";

  const jdReference = isJdRef(url) ? String(url) : "";
  const notes = (ISO_DATE_RE.test(String(postedAt ?? "")) ? `; posted: ${postedAt}` : "")
    + (!evaluation.full ? `; Focused evaluation: ${evaluation.sections.join(", ") || "fit score only"}` : "")
    + (jdReference ? `; JD: ${jdReference}` : "");

  const written = await spawnScript({
    spawnFn, execPath, root: coreRoot, cwd: root,
    script: "persist-evaluation-report.mjs",
    input: JSON.stringify({
      markdown,
      num,
      today,
      company: meta.company,
      role: meta.role,
      score: meta.score,
      via: meta.via,
      url: postingUrl,
      notes,
      reportFile,
    }),
  });
  if (!written.ok) {
    return finish(written.stderr || "Could not save the evaluation report: persist-evaluation-report.mjs failed.");
  }

  const merged = await spawnScript({
    spawnFn, execPath, root: coreRoot, cwd: root, script: "merge-tracker.mjs",
  });
  if (!merged.ok) {
    return finish(`The report was saved but merge-tracker.mjs failed: ${merged.stderr || "non-zero exit"}.`);
  }
  const held = await finish(null);
  if (held) return held;
  const warnings = [];
  if (merged.stderr) warnings.push(merged.stderr);

  const pipelinePath = path.join(root, "data", "pipeline.md");
  const inboxTarget = postingUrl || jdReference;
  if (inboxTarget && fs.existsSync(pipelinePath)) {
    try {
      const completed = await setInboxSkip(pipelinePath, inboxTarget, true, {
        lockModule: path.join(coreRoot, "pipeline-lock.mjs"),
      });
      if (!completed.ok && !["unmatched", "not-found"].includes(completed.error)) {
        warnings.push("Evaluation saved, but the inbox checkbox could not be updated.");
      }
    } catch {
      warnings.push("Evaluation saved, but the inbox checkbox could not be updated.");
    }
  }
  return { ok: true, num, reportFile, warnings };
}
