import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("pipeline-cv-ref implements fallback chain for evaluate, pdf, and cover letter", () => {
  const lib = readFileSync(join(webRoot, "src/lib/pipeline-cv-ref.ts"), "utf8");
  assert.match(lib, /export async function resolvePipelineCvReference\(/);
  assert.match(lib, /if \(kind === "cover"\)/);
  assert.match(lib, /if \(desired === "upload"\)/);
  assert.match(lib, /if \(desired === "tailored_cv"\)/);
  assert.match(lib, /fallbackUsed: true/);
});

test("cv-ref API route supports GET, POST (JSON & multipart upload), and DELETE with auth", () => {
  const route = readFileSync(join(webRoot, "src/app/api/pipeline/[id]/cv-ref/route.ts"), "utf8");
  assert.match(route, /export async function GET\(/);
  assert.match(route, /export async function POST\(/);
  assert.match(route, /export async function DELETE\(/);
  assert.match(route, /withApiAuth\(/);
  assert.match(route, /multipart\/form-data/);
});

test("/api/run and PipelineDetailTools wire pipelineId and cvSource cleanly", () => {
  const run = readFileSync(join(webRoot, "src/app/api/run/route.ts"), "utf8");
  assert.match(run, /resolvePipelineCvReference\(/);
  assert.match(run, /effectivePipelineId/);
  assert.match(run, /--- CV \(\$\{resolvedCv\.label\}\) ---/);

  const tools = readFileSync(join(webRoot, "src/components/pipeline/pipeline-detail-tools.tsx"), "utf8");
  assert.match(tools, /\/api\/pipeline\/\$\{encodeURIComponent\(id\)\}\/cv-ref/);
  assert.match(tools, /pipelineId: id/);
  assert.match(tools, /cvSource/);
  assert.match(tools, /CV: Tailored CV/);

  const reportView = readFileSync(join(webRoot, "src/components/report-view.tsx"), "utf8");
  assert.match(reportView, /hasTailoredCv=\{disk\.exists\}/);
});
