import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(WEB_ROOT, rel), "utf8");

test("swal exports async alertInfo helper", () => {
  const src = read("src/lib/swal.ts");
  assert.ok(src.includes("export async function alertInfo("));
  assert.ok(src.includes('icon: "info"'));
});

test("QuickEvaluate shows SweetAlert info and redirects to /jobs/[id]", () => {
  const src = read("src/components/quick-evaluate.tsx");
  assert.ok(src.includes("useRouter"));
  assert.ok(src.includes("alertInfo("));
  assert.ok(src.includes("router.push(`/jobs/${jobId}`)"));
});

test("PasteJobForm shows SweetAlert info and redirects to /jobs/[id] on evaluate", () => {
  const src = read("src/components/paste-job-form.tsx");
  assert.ok(src.includes("useRouter"));
  assert.ok(src.includes("alertInfo("));
  assert.ok(src.includes("router.push(`/jobs/${jobId}`)"));
});
