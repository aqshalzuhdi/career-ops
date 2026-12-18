import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("u3-storage includes .career-ops-web/pipeline-cv-refs/ and .career-ops-web/runs/", () => {
  const src = readFileSync(join(webRoot, "src/lib/u3-storage.ts"), "utf8");
  assert.match(src, /"\.career-ops-web\/pipeline-cv-refs\/"/);
  assert.match(src, /"\.career-ops-web\/runs\/"/);
});

test("cv-ref and runs/save routes sync changes immediately with U3", () => {
  const cvRef = readFileSync(join(webRoot, "src/app/api/pipeline/[id]/cv-ref/route.ts"), "utf8");
  assert.match(cvRef, /pullUserFileFromU3\(/);
  assert.match(cvRef, /pushUserFileToU3\(/);
  assert.match(cvRef, /deleteUserFileFromU3\(/);

  const runsSave = readFileSync(join(webRoot, "src/app/api/runs/save/route.ts"), "utf8");
  assert.match(runsSave, /pushUserFileToU3\(/);
  assert.match(runsSave, /\.career-ops-web\/runs\/\$\{safeId\}\.md/);
});
