import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { restoreStoredJobs } from "../src/lib/jobs-persist.mjs";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("restoreStoredJobs preserves running jobs when preserveRunning is true", () => {
  const stored = [{ id: "job-1", status: "running", title: "Evaluate URL", steps: [{ kind: "status", label: "Starting…", ts: 1 }] }];
  const preserved = restoreStoredJobs(stored, 99, { preserveRunning: true });
  assert.equal(preserved[0].status, "running");
  assert.equal(preserved[0].steps.length, 1);

  const defaultRestored = restoreStoredJobs(stored, 99);
  assert.equal(defaultRestored[0].status, "error");
  assert.equal(defaultRestored[0].interruptedByReload, true);
});

test("server tracker and /api/run wiring keep tracked jobs alive across hard reload", () => {
  const storeLib = readFileSync(join(webRoot, "src/lib/active-jobs-store.ts"), "utf8");
  assert.match(storeLib, /__careerOpsActiveJobs/);
  assert.match(storeLib, /export function startActiveJob\(/);
  assert.match(storeLib, /export function recordActiveJobEvent\(/);
  assert.match(storeLib, /export function finishActiveJobIfRunning\(/);
  assert.match(storeLib, /export function getActiveJob\(/);

  const statusRoute = readFileSync(join(webRoot, "src/app/api/run/status/route.ts"), "utf8");
  assert.match(statusRoute, /withApiAuth\(/);
  assert.match(statusRoute, /getActiveJob\(/);

  const runSrc = readFileSync(join(webRoot, "src/app/api/run/route.ts"), "utf8");
  assert.match(runSrc, /startActiveJob\(actorUsername, trackedJobId/);
  assert.match(runSrc, /recordActiveJobEvent\(actorUsername, trackedJobId/);
  assert.match(runSrc, /finishActiveJobIfRunning\(actorUsername, trackedJobId/);
  assert.match(runSrc, /if \(trackedJobId\) return;/);
  assert.match(runSrc, /if \(!trackedJobId && writeToken !== null\) releaseTrackerWrite\(writeToken\);/);

  const jobStoreSrc = readFileSync(join(webRoot, "src/components/jobs/job-store.tsx"), "utf8");
  assert.match(jobStoreSrc, /\/api\/run\/status\?id=/);
  assert.match(jobStoreSrc, /preserveRunning:\s*true/);
  assert.match(jobStoreSrc, /jobId:\s*id/);
});
