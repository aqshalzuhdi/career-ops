import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  INTERRUPTED_RELOAD_LABEL,
  isInterruptedJob,
  restoreStoredJobs,
} from "../src/lib/jobs-persist.mjs";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("isInterruptedJob detects jobs interrupted by page reload without flagging real errors", () => {
  const [interrupted] = restoreStoredJobs(
    [{ id: "job-1", status: "running", title: "Evaluate Co", steps: [] }],
    123,
  );
  assert.equal(interrupted.interruptedByReload, true);
  assert.equal(interrupted.steps.at(-1).label, INTERRUPTED_RELOAD_LABEL);
  assert.equal(isInterruptedJob(interrupted), true);

  // Legacy stored jobs without interruptedByReload flag are still detected by terminal label.
  assert.equal(
    isInterruptedJob({
      id: "job-legacy",
      status: "error",
      steps: [{ kind: "status", label: INTERRUPTED_RELOAD_LABEL, ts: 1 }],
    }),
    true,
  );

  // Real errors and other statuses must not be misclassified as interrupted.
  assert.equal(
    isInterruptedJob({
      id: "job-err",
      status: "error",
      steps: [{ kind: "status", label: "Connection error", ts: 1 }],
    }),
    false,
  );
  assert.equal(isInterruptedJob({ id: "job-done", status: "done", steps: [] }), false);
  assert.equal(isInterruptedJob({ id: "job-run", status: "running", steps: [] }), false);
  assert.equal(isInterruptedJob({ id: "job-gate", status: "gated", steps: [] }), false);
  assert.equal(isInterruptedJob(null), false);
});

test("/jobs/[id] renders interrupted state instead of destructive error banner on reload", () => {
  const src = readFileSync(join(webRoot, "src/app/jobs/[id]/page.tsx"), "utf8");
  assert.match(src, /import\s+\{\s*isInterruptedJob\s*\}\s+from\s+"@\/lib\/jobs-persist\.mjs"/);
  assert.match(src, /const interrupted = !gate && isInterruptedJob\(job\);/);
  assert.match(src, /Proses Terjeda \(Halaman Dimuat Ulang\)/);
  assert.match(src, /border-warning-border bg-warning-soft\/50/);
});
