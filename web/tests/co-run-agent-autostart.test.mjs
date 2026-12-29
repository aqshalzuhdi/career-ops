import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");

test("co-run.sh auto-starts server-control-agent.mjs loop with flock and optional .env.agent", () => {
  const sh = fs.readFileSync(path.join(repoRoot, "scripts/deploy/co-run.sh"), "utf8");
  assert.match(sh, /AGENT_ENV="\/opt\/career-ops\/\.env\.agent"/);
  assert.match(sh, /CAREER_OPS_DISABLE_AGENT/);
  assert.match(sh, /exec 8>\/tmp\/co-agent\.lock/);
  assert.match(sh, /flock -n 8/);
  assert.match(sh, /CAREER_OPS_NODE_ID/);
  assert.match(sh, /server-control-agent\.mjs/);
  assert.match(sh, /--once/);
});
