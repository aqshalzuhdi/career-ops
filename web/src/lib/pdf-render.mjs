
import fs from "node:fs";
import path from "node:path";
import { dataFolderMissingMessage } from "./core/data-root.mjs";

export function pdfRunOutcome({ envelope, noOutputMessage, sawError, cleanExit, hasPaths }) {

  if (noOutputMessage) return { ok: false, message: noOutputMessage };
  if (envelope?.ok !== true || !cleanExit || sawError || !hasPaths) {
    const why = envelope && envelope.ok === false ? ` (${envelope.error})` : "";
    return {
      ok: false,
      message: `This run didn't produce a tailored CV to render, so no PDF was generated - re-run it to verify.${why}`,
    };
  }
  return { ok: true };
}

export function writeCvHtml({ pdfPaths, html }) {
  try {
    fs.writeFileSync(pdfPaths.html, html, "utf8");
    return { ok: true };
  } catch (err) {

    return { ok: false, error: `Could not save the tailored CV to ${err.path ?? pdfPaths.html}: ${err.message}` };
  }
}

export const OVERFLOW_DRAFT_RE = /Overflow draft: (.*?\.overflow(?:-\d+)?\.pdf) \(/m;

export function pdfFingerprint(file) {
  try {
    const s = fs.statSync(file);
    return `${s.ino}:${s.mtimeMs}:${s.size}`;
  } catch {
    return null;
  }
}

export function spawnGeneratePdf({ spawnFn, execPath, coreRoot, html, finalPdf, format, reportNum, dataRoot }) {
  if (dataRoot && !fs.existsSync(dataRoot)) {
    return Promise.resolve({ ok: false, delivered: false, stderr: dataFolderMissingMessage(dataRoot) });
  }
  const before = pdfFingerprint(finalPdf);
  const env = { ...process.env, CAREER_OPS_PDF_SHARED: "1" };
  if (dataRoot) env.CAREER_OPS_ROOT = dataRoot;
  return new Promise((resolve) => {
    const child = spawnFn(
      execPath,

      [path.join(coreRoot, "generate-pdf.mjs"), html, finalPdf, `--format=${format}`, `--report=${reportNum}`, "--allow-reorder"],

      {
        cwd: coreRoot,
        windowsHide: true,
        env,
      },
    );
    let stderr = "";

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => {
      const ok = code === 0;
      const after = pdfFingerprint(finalPdf);
      const landed = after !== null && after !== before;
      resolve({ ok, delivered: ok && landed, stderr: stderr.trim() });
    });
    child.on("error", (e) => resolve({ ok: false, delivered: false, stderr: `PDF rendering failed to start: ${e.message}` }));
  });
}

export function spawnAtsPdf({ spawnFn, execPath, coreRoot, html, finalPdf, format, dataRoot }) {
  if (dataRoot && !fs.existsSync(dataRoot)) {
    return Promise.resolve({ ok: false, delivered: false, stderr: dataFolderMissingMessage(dataRoot) });
  }
  const before = pdfFingerprint(finalPdf);
  const env = { ...process.env, CAREER_OPS_PDF_SHARED: "1" };
  if (dataRoot) env.CAREER_OPS_ROOT = dataRoot;
  return new Promise((resolve) => {
    const child = spawnFn(
      execPath,
      [path.join(coreRoot, "generate-pdf.mjs"), html, finalPdf, `--format=${format}`, "--allow-reorder"],
      {
        cwd: coreRoot,
        windowsHide: true,
        env,
      },
    );
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => {
      const ok = code === 0;
      const after = pdfFingerprint(finalPdf);
      const landed = after !== null && after !== before;
      resolve({ ok, delivered: ok && landed, stderr: stderr.trim() });
    });
    child.on("error", (e) => resolve({ ok: false, delivered: false, stderr: `ATS PDF rendering failed to start: ${e.message}` }));
  });
}

export function undeliveredRenderError(render, finalPdf) {
  if (!render.ok) return failureReason(render.stderr);
  const budgetLine = /CV is \d+ pages?; the allowed maximum is \d+ pages?\./.exec(render.stderr)?.[0] ?? null;
  const draftPath = OVERFLOW_DRAFT_RE.exec(render.stderr)?.[1];
  const draftName = draftPath ? path.basename(draftPath) : null;
  if (!budgetLine && !draftName) {

    return `PDF rendering reported success but wrote nothing to ${path.basename(finalPdf)}.`;
  }
  const budget = budgetLine ?? "The CV is over its page budget.";
  const named = draftName ? `${budget} No PDF was written; the over-budget draft is ${draftName}. Trim the CV and render again.` : null;
  return named && named.length <= 200
    ? named
    : `${budget} No PDF was written: the over-budget render was kept as an .overflow.pdf draft beside it. Trim the CV and render again.`;
}

export function markTrackerReady({ spawnFn, execPath, coreRoot, reportNum, dataRoot }) {
  if (dataRoot && !fs.existsSync(dataRoot)) {
    return Promise.resolve({ ok: false, code: null, data: null, stderr: dataFolderMissingMessage(dataRoot) });
  }
  return new Promise((resolve) => {
    const child = spawnFn(execPath, [path.join(coreRoot, "mark-pdf-ready.mjs"), reportNum, "--json"], {
      cwd: coreRoot,
      windowsHide: true,
      ...(dataRoot ? { env: { ...process.env, CAREER_OPS_ROOT: dataRoot } } : {}),
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString(); });
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.on("close", (code) => {
      let data = null;
      try { data = JSON.parse(stdout); } catch {  }
      resolve({ ok: code === 0, code, data, stderr: stderr.trim() });
    });
    child.on("error", (e) => resolve({ ok: false, code: null, data: null, stderr: `mark-pdf-ready.mjs failed to start: ${e.message}` }));
  });
}

export function cleanupPdfScratch(scratchDir, prefix) {
  let entries;
  try {
    entries = fs.readdirSync(scratchDir);
  } catch (err) {
    console.error(`pdf scratch cleanup: could not list ${scratchDir}: ${err.message}`);
    return;
  }
  for (const f of entries) {
    if (!f.startsWith(prefix)) continue;
    try {
      fs.rmSync(path.join(scratchDir, f), { force: true });
    } catch (err) {
      console.error(`pdf scratch cleanup: could not remove ${f}: ${err.message}`);
    }
  }
}

export function keepTailoredHtml(pdfPaths, warnings) {
  const published = pdfPaths.finalPdf.replace(/\.pdf$/i, ".html");
  let stagingDir;
  try {

    fs.rmSync(published, { force: true });
    stagingDir = fs.mkdtempSync(path.join(path.dirname(published), ".cv-html-"));
    const staged = path.join(stagingDir, "tailored.html");
    fs.copyFileSync(pdfPaths.html, staged);
    fs.renameSync(staged, published);
  } catch (err) {
    warnings.push(`PDF rendered, but its HTML was not kept for the CV Studio: ${err.message}`);
  } finally {
    if (stagingDir) {
      try {
        fs.rmSync(stagingDir, { recursive: true, force: true });
      } catch (err) {
        warnings.push(`Could not remove temporary CV HTML: ${err.message}`);
      }
    }
  }
}

export function failureReason(stderr) {
  const lines = (stderr || "").split("\n").map((l) => l.trim()).filter(Boolean);
  const start = lines.findIndex((l) => l.startsWith("❌"));
  const picked = start >= 0 ? lines.slice(start) : lines;
  return picked.length > 0 ? picked.join("\n") : "PDF rendering failed.";
}

export async function renderAndMarkPdf({ spawnFn, execPath, coreRoot, pdfPaths, format, reportNum, dataRoot, ats = null }) {
  const warnings = [];

  const render = await spawnGeneratePdf({ spawnFn, execPath, coreRoot, html: pdfPaths.html, finalPdf: pdfPaths.finalPdf, format, reportNum, dataRoot });
  if (render.delivered) keepTailoredHtml(pdfPaths, warnings);
  const atsTarget = ats?.html && ats.finalPdf && ats.finalPdf !== pdfPaths.finalPdf ? ats.finalPdf : null;
  if (render.delivered && atsTarget) {
    const atsRender = await spawnAtsPdf({ spawnFn, execPath, coreRoot, html: ats.html, finalPdf: atsTarget, format, dataRoot });
    if (!atsRender.delivered) {
      try {
        fs.rmSync(atsTarget, { force: true });
      } catch (err) {
        warnings.push(`Could not remove the previous ATS PDF ${path.basename(atsTarget)}: ${err.message}`);
      }
      const why = atsRender.ok
        ? undeliveredRenderError(atsRender, atsTarget)
        : (atsRender.stderr || "render failed");
      warnings.push(`ATS PDF was not created: ${why}. Apply will use the styled PDF.`);
    }
  }
  cleanupPdfScratch(path.dirname(pdfPaths.html), `cv-web-${reportNum}.`);

  if (!render.delivered) {
    return { kind: "render-failed", error: undeliveredRenderError(render, pdfPaths.finalPdf) };
  }

  for (const line of render.stderr.split("\n")) {
    const text = line.trim();
    if (text) warnings.push(text);
  }

  const mark = await markTrackerReady({ spawnFn, execPath, coreRoot, reportNum, dataRoot });
  if (!mark.ok) {
    console.error(`mark-pdf-ready.mjs failed for report #${reportNum}: ${mark.data?.error ?? mark.stderr}`);
    warnings.push(
      mark.data?.error
        ? `PDF rendered, but the tracker wasn't updated: ${mark.data.error}`
        : `PDF rendered, but the tracker's PDF column wasn't updated automatically - run \`node mark-pdf-ready.mjs ${reportNum}\` manually.`,
    );
  }

  return { kind: "rendered", warnings };
}
