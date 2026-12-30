import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const repoRoot = path.resolve(root, "..");

test("0.174.2 bumps web/package.json version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.175.0");
});

test("0.174.2 adds scheduled-jobs-runner keep-alive loop with flock and full node path to co-run.sh", () => {
  const corun = fs.readFileSync(path.join(repoRoot, "scripts/deploy/co-run.sh"), "utf8");
  assert.match(corun, /NODE_BIN="\$\(command -v node \|\| echo \/usr\/bin\/node\)"/);
  assert.match(corun, /co-scheduler-loop\.lock/);
  assert.match(corun, /flock -n \/tmp\/co-scheduler\.lock "\$NODE_BIN" "\$SCHEDULER_SCRIPT" --once/);
  assert.match(corun, /\[ ! -f \/tmp\/co-sync\.building \]/);
});

test("0.174.2 adds scheduler keep-alive respecting globalPaused in server-control-agent.mjs and full node path in cron builder", () => {
  const agent = fs.readFileSync(path.join(root, "scripts/server-control-agent.mjs"), "utf8");
  assert.match(agent, /function ensureScheduledJobsRunnerTick\(root, dataRoot\)/);
  assert.match(agent, /cfg\?\.schedulerPolicy\?\.globalPaused === true/);
  assert.match(agent, /process\.execPath \|\| "\/usr\/bin\/node"/);
  assert.match(agent, /ensureScheduledJobsRunnerTick\(root, dataRoot\);/);

  const ssh = fs.readFileSync(path.join(root, "src/lib/server-control-ssh.ts"), "utf8");
  assert.match(ssh, /flock -n \/tmp\/co-scheduler\.lock \/usr\/bin\/node \$\{cleanRoot\}\/web\/scripts\/scheduled-jobs-runner\.mjs --once/);
  assert.match(ssh, /\/usr\/bin\/node \$\{cleanRoot\}\/web\/scripts\/server-control-agent\.mjs --once/);
});
