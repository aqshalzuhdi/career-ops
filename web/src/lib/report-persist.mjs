/**
 * report-persist.mjs: persist a web evaluate run's report and tracker row.
 *
 * The evaluate agent used to hold Write and Bash so it could run
 * reserve-report-num.mjs, write reports/, write a TSV, and merge-tracker.mjs.
 * Those tools are unscoped, so a posting in its context could aim them anywhere.
 * The agent now emits the report in a <<report-md>> envelope. This module
 * reserves a number, asks persist-evaluation-report.mjs to write the report
 * and the headed addition, merges, then releases the sentinel.
 *
 * spawnFn / execPath / root are injected so tests substitute a fake child
 * process and never touch the real allocator or tracker.
 */
import path from "node:path";
import { ensureTrackerNotesColumn } from "./tracker-notes-column.mjs";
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
const TITLE_RE = /^#\s+Evaluation:\s+(.+?)\s+(?:—|--|–|-)\s+(.+)$/m;

/**
 * Did this evaluate run produce a report worth persisting?
 *
 * Pure, and here rather than in the route, because it is the decision point
 * for the backend evaluate pipeline: nothing is written unless this says yes.
 *
 * @param {{envelope: object|undefined, noOutputMessage: string|null, sawError: boolean, cleanExit: boolean, text?: string}} signals
 * @returns {{ok: true} | {ok: false, message: string, gated?: true, reason?: string, confirmationRequired?: true}}
 */
export function evaluateRunOutcome({ envelope, noOutputMessage, sawError, cleanExit, text }) {
  if (noOutputMessage) return { ok: false, message: noOutputMessage };
  if (cleanExit && !sawError && envelope?.ok === true && evaluationGateConflictsWithReport(text)) {
    return { ok: false, message: "The evaluation returned both a report and a confirmation stop, so nothing was saved. Review the output before running it again." };
  }
  // Real process/stream failures remain authoritative even if partial output
  // happened to contain a gate declaration before the failure.
  if (cleanExit && !sawError && envelope?.ok === false
      && envelope.error === "The agent emitted no <<report-md>> envelope, so there is no report to save.") {
    const stopped = classifyEvaluationGate(text);
    if (stopped) return { ok: false, gated: true, ...stopped };
  }
  // A clean exit with no envelope at all is the agent's own decision (e.g. it
  // could not read the posting): say so and point at what the job page shows,
  // instead of asking for a plain re-run. A malformed envelope (unclosed,
  // duplicated, missing sections) is not a decision and keeps the re-run advice.
  // The message names no internal markers: the envelope error is not screen text.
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
      message: `This evaluation didn't produce a report to save, so it isn't in your tracker — re-run it to verify.${why}`,
    };
  }
  return { ok: true };
}

/** Map an unpersisted terminal outcome to the route's event contract.
 * Report success stays with the persistence coordinator, never this helper.
 * @param {ReturnType<typeof evaluateRunOutcome>} outcome
 * @param {{tokens?: number, costUsd?: number|null}} usage
 */
export function evaluationOutcomeEvent(outcome, { tokens, costUsd } = {}) {
  if (outcome.ok) return null;
  if (outcome.gated) return { type: "gated", reason: outcome.reason, message: outcome.message, confirmationRequired: outcome.confirmationRequired, tokens, costUsd };
  return { type: "error", msg: outcome.message };
}

/**
 * Read a YAML scalar from a Machine Summary fence. Quoted or bare; `null` / `~`
 * / empty → null. Does not parse nested maps — company/role/score/via are
 * top-level scalars in batch/batch-prompt.md.
 *
 * @param {string} block
 * @param {string} key
 * @returns {string|null}
 */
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

/**
 * Score as the tracker writes it (`X.X/5`). Null unless the value is a finite
 * number in 0..5. A trailing `/5` does not skip that range check.
 * @param {string|null} raw
 * @returns {string|null}
 */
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

/**
 * Company, role, score, via from the report. Machine Summary wins; the
 * `# Evaluation: Company — Role` title is the fallback for company/role.
 *
 * @param {string} markdown
 * @returns {{ok: true, company: string, role: string, score: string, via: string|null} | {ok: false, error: string}}
 */
const TSV_BREAK = /[\t\r\n]/;

/** Model-derived tracker cells cannot carry TSV control characters. */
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

/**
 * Filename slug for a report. `?` (unknown end employer, #1596) becomes
 * `confidential` or `confidential-{agency}`. Empty after slugify → `company`.
 * @param {string} company
 * @param {string|null} via
 * @returns {string}
 */
export function reportSlug(company, via) {
  if (company === "?") {
    const agency = via ? slugify(via) : "";
    return agency ? `confidential-${agency}` : "confidential";
  }
  return slugify(company) || "company";
}

/**
 * Labels for the required-plus-notes prefix. Same spelling and order as
 * `TSV_ADDITION_HEADER` in tracker-parse.mjs. merge-tracker resolves a headed
 * addition by name, so a cell with no label is dropped and a cell under the
 * wrong label is stored as that column.
 *
 * The file bytes are written by persist-evaluation-report.mjs, which builds
 * the same row from lib/tracker-addition.mjs. This copy stays here because
 * the Next bundle cannot import that file. The parity test locks them.
 */
const ADDITION_LABELS = ["num", "date", "company", "role", "status", "score", "pdf", "report", "notes"];

/**
 * Header row plus one data row. `via` and `url` are appended only when set,
 * in that order, so the URL stays under `url` and the agency stays under `via`.
 * The via cell is the agency name. The headed parser strips a `via=` prefix
 * if one is present. An empty URL is omitted, not written as a blank cell.
 *
 * @param {{num: string, today: string, company: string, role: string, score: string, reportFile: string, notes: string, via: string|null, url: string}} row
 * @returns {string}
 */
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

// Scripts live in the checkout (`root` here is where the script is) but run
// with the data root as cwd: persist-evaluation-report.mjs writes under its
// cwd, and a relative override such as CAREER_OPS_ADDITIONS resolves against
// it in every step, so the writer and merge-tracker.mjs agree on one folder.
function spawnScript({ spawnFn, execPath, root, cwd = root, script, args = [], input = null }) {
  return new Promise((resolve) => {
    // windowsHide: see api/doctor/route.ts — a stale inherited console kills
    // every child with 0xC0000142 on Windows; never inherit one.
    const child = spawnFn(execPath, [path.join(root, script), ...args], { cwd, env: { ...process.env, CAREER_OPS_DATA_DIR: cwd, CAREER_OPS_ROOT: cwd }, windowsHide: true });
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

const JD_SECTION_HEADING_RE = /^##[ \t]+Job Description\b[^\n]*$/i;
const NEXT_H2_HEADING_RE = /^##[ \t]+/;
const MACHINE_SUMMARY_HEADING_RE = /^##[ \t]+Machine Summary\b/i;
const MISSING_JD_RE = /(?:verbatim\s+jd\s+archive\s+cannot\s+be\s+produced|previous\s+evaluation\s+report\s+containing\s+selected\s+jd|not\s+the\s+complete\s+original\s+job\s+description|cannot\s+be\s+produced\s+from\s+this\s+source|job\s+description\s+(?:is\s+)?(?:not\s+available|unavailable|missing|not\s+provided))/i;

/**
 * Extract the verbatim `## Job Description` section (outside fenced code blocks).
 * @param {string} markdown
 * @returns {{heading: string, body: string, full: string, start: number, end: number} | null}
 */
export function extractJobDescriptionSection(markdown) {
  const text = String(markdown ?? "");
  if (!text) return null;
  const lines = text.split(/\r?\n/);
  const offsets = [];
  let pos = 0;
  for (let i = 0; i < lines.length; i++) {
    offsets.push(pos);
    pos += lines[i].length + (text[pos + lines[i].length] === "\r" ? 2 : 1);
  }
  let inFence = false;
  let startIdx = -1;
  let endIdx = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```/.test(line.trim())) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (startIdx < 0) {
      if (JD_SECTION_HEADING_RE.test(line)) startIdx = i;
    } else if (NEXT_H2_HEADING_RE.test(line)) {
      endIdx = i;
      break;
    }
  }
  if (startIdx < 0) return null;
  const start = offsets[startIdx];
  const end = endIdx < lines.length ? offsets[endIdx] : text.length;
  const heading = lines[startIdx].trim();
  const body = lines.slice(startIdx + 1, endIdx).join("\n").trim();
  const full = text.slice(start, end).trimEnd();
  return { heading, body, full, start, end };
}

/**
 * @param {string} body
 * @returns {boolean}
 */
export function isMissingJobDescriptionSection(body) {
  const trimmed = String(body ?? "").trim();
  if (trimmed.length < 40) return true;
  if (trimmed.length < 1200 && MISSING_JD_RE.test(trimmed)) return true;
  return false;
}

/**
 * Preserve the previous report's verbatim `## Job Description` section when saving
 * a fallback re-evaluation so the model never replaces or drops the archived JD.
 * @param {string} markdown
 * @param {string | undefined | null} fallbackJdSection
 * @returns {string}
 */
export function preserveJobDescriptionSection(markdown, fallbackJdSection) {
  const text = String(markdown ?? "");
  const fallback = String(fallbackJdSection ?? "").trim();
  if (!fallback) return text;
  const normalizedFallback = /^##[ \t]+Job Description\b/i.test(fallback)
    ? fallback
    : `## Job Description (archived verbatim)\n\n${fallback}`;
  const existing = extractJobDescriptionSection(text);
  if (existing) {
    const before = text.slice(0, existing.start).trimEnd();
    const after = text.slice(existing.end).trimStart();
    return `${before ? `${before}\n\n` : ""}${normalizedFallback}${after ? `\n\n${after}` : "\n"}`;
  }
  const lines = text.split(/\r?\n/);
  let pos = 0;
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```/.test(line.trim())) inFence = !inFence;
    else if (!inFence && MACHINE_SUMMARY_HEADING_RE.test(line)) {
      const before = text.slice(0, pos).trimEnd();
      const after = text.slice(pos).trimStart();
      return `${before ? `${before}\n\n` : ""}${normalizedFallback}\n\n${after}`;
    }
    pos += line.length + (text[pos + line.length] === "\r" ? 2 : 1);
  }
  return `${text.trimEnd()}\n\n${normalizedFallback}\n`;
}

/**
 * Reserve a report number, write the report + TSV, merge the tracker, release
 * the sentinel. Never throws: the caller routes `{ok:false}` through the same
 * honesty gate as every other evaluate failure.
 *
 * @param {{spawnFn: Function, execPath: string, root: string, coreRoot?: string, markdown: string, url: string, today: string, postedAt?: string, evaluationSections?: string[], fallbackJdSection?: string}} args
 * @returns {Promise<{ok: true, num: string, reportFile: string, warnings: string[]} | {ok: false, error: string}>}
 */
export async function persistEvaluation({ spawnFn, execPath, root, coreRoot = root, markdown, url, today, postedAt, evaluationSections = undefined, fallbackJdSection = undefined }) {
  if (fallbackJdSection) {
    markdown = preserveJobDescriptionSection(markdown, fallbackJdSection);
  }
  const evaluation = parseEvaluationOptions(evaluationSections);
  if (!evaluation.ok) return { ok: false, error: evaluation.error };
  if (!evaluation.full) {
    // Scope is user-selected request data, never a model-inferred claim.
    const scope = evaluation.sections.join(", ") || "fit score only";
    // Only normalize the report header; matching text in the archived JD is data.
    const bodyStart = markdown.search(/^##\s|^---\s*$/m);
    const cut = bodyStart < 0 ? markdown.length : bodyStart;
    const header = markdown.slice(0, cut)
      .replace(/^\*\*Evaluation scope:\*\*[^\n]*\n?/gmi, "")
      .replace(/^(# .+)$/m, `$1\n\n**Evaluation scope:** Focused — ${scope}.`);
    markdown = header + markdown.slice(cut);
  }
  if (!ISO_DATE_RE.test(String(today ?? ""))) {
    return { ok: false, error: `Invalid evaluation date "${today}" — expected YYYY-MM-DD.` };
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

  // One release. A failed --release is not success: the sentinel would stay
  // held and the next evaluate could not take a number. When the save also
  // failed, both errors come back. When only the release failed, say the
  // report was saved.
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

  // A tab or newline in the URL would split the tracker row. Refuse before
  // any write, and release the number. Do not blank the URL and continue.
  if (tsvUnsafe(String(url ?? ""))) {
    return finish("The posting URL has a tab or newline, so the tracker row cannot be built.");
  }

  const slug = reportSlug(meta.company, meta.via);
  const reportFile = `${num}-${slug}-${today}.md`;
  // The backend owns the path. A slug of `..` cannot happen (slugify strips
  // non-alphanumerics) but a report written outside reports/ would be the
  // original hole this module exists to close — refuse rather than join.
  if (path.basename(reportFile) !== reportFile || reportFile.includes("..")) {
    return finish(`Refusing to write report "${reportFile}" — the filename is not a single path segment.`);
  }

  const reportsDir = path.join(root, "reports");
  const additionsDir = path.join(root, "batch", "tracker-additions");
  const reportPath = path.join(reportsDir, reportFile);
  const tsvPath = path.join(additionsDir, `${num}-${slug}.tsv`);
  if (path.dirname(reportPath) !== reportsDir || path.dirname(tsvPath) !== additionsDir) {
    return finish("Refusing to persist outside reports/ or batch/tracker-additions/.");
  }

  const postingUrl = /^https?:\/\//i.test(String(url ?? "")) ? String(url) : "";
  // A pasted JD (#7854) has no posting URL, so the TSV's url field stays empty:
  // it is the key merge-tracker dedupes on, and a file path there would key to
  // nothing. The reference goes in the notes instead, where outcome.mjs looks
  // for a `local:jds/…` capture before it tries to re-archive a live URL.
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

  try {
    const kwScript = path.join(coreRoot, "keyword-match.mjs");
    if (fs.existsSync(kwScript) && fs.existsSync(reportPath)) {
      const kwRun = await spawnScript({
        spawnFn,
        execPath,
        root: coreRoot,
        cwd: root,
        script: "keyword-match.mjs",
        args: [reportPath],
      });
      if (kwRun.ok && kwRun.stdout && kwRun.stdout.trim()) {
        const kwBlock = `## Keyword Coverage\n\n${kwRun.stdout.trim()}\n`;
        const currentMd = fs.readFileSync(reportPath, "utf8");
        const manualRe = /The automated keyword-match\.mjs coverage check was not run in this headless pass \(no shell\)\.[\s\S]*?(?=\n##\s|$)/i;
        const sectionRe = /##\s*Keyword Coverage\b[\s\S]*?(?=\n##\s|$)/i;
        let nextMd = currentMd;
        if (sectionRe.test(currentMd)) {
          nextMd = currentMd.replace(sectionRe, kwBlock.trimEnd());
        } else if (manualRe.test(currentMd)) {
          nextMd = currentMd.replace(manualRe, kwBlock.trimEnd());
        } else {
          nextMd = `${currentMd.trimEnd()}\n\n${kwBlock}`;
        }
        if (nextMd !== currentMd) {
          fs.writeFileSync(reportPath, nextMd, "utf8");
        }
      }
    }
  } catch {}

  try {
    ensureTrackerNotesColumn(path.join(root, "data", "applications.md"));
  } catch {}
  const merged = await spawnScript({
    spawnFn, execPath, root: coreRoot, cwd: root, script: "merge-tracker.mjs",
  });
  if (!merged.ok) {
    return finish(`The report was saved but merge-tracker.mjs failed: ${merged.stderr || "non-zero exit"}.`);
  }
  const held = await finish(null);
  if (held) return held;
  const warnings = [];
  if (merged.stderr) {
    if (/tracker has no URL column|URL dedup is INACTIVE/i.test(merged.stderr)) {
      const backfilled = await spawnScript({
        spawnFn, execPath, root: coreRoot, cwd: root, script: "merge-tracker.mjs", args: ["--backfill-urls"],
      });
      if (backfilled.ok) {
        warnings.push("ℹ️ Kolom URL ditambahkan otomatis ke tracker kamu agar deduplikasi URL aktif.");
      } else {
        warnings.push(merged.stderr);
      }
    } else {
      warnings.push(merged.stderr);
    }
  }
  // Complete the discovery only after the report and tracker row were saved.
  // A direct URL evaluation may have no inbox entry. Failure here must not
  // turn a saved evaluation into a failed one; readInbox also reconciles
  // against the tracker, so an old checkbox cannot resurrect the posting.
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
