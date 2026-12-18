import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(WEB_ROOT, "src/app/jobs/[id]/page.tsx"), "utf8");

test("JobPage calls useState before early return on !ready and notFound()", () => {
  const hookIdx = src.indexOf('const [customCmd, setCustomCmd] = useState("");');
  const readyReturnIdx = src.indexOf("if (!ready) return <JobLoading />;");
  const notFoundIdx = src.indexOf("if (!job) notFound();");
  assert.ok(hookIdx > 0, "useState for customCmd should exist");
  assert.ok(readyReturnIdx > 0, "early return for !ready should exist");
  assert.ok(hookIdx < readyReturnIdx, "useState must be called before !ready early return");
  assert.ok(hookIdx < notFoundIdx, "useState must be called before notFound() early return");
});
