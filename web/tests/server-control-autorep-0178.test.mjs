import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");

test("0.178.0 bumps web/package.json version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "web", "package.json"), "utf8"));
  assert.equal(pkg.version, "0.178.0");
});

test("0.178.0 removes double-flock co-sync.sh in server-control-ssh.ts", () => {
  const src = fs.readFileSync(path.join(repoRoot, "web", "src", "lib", "server-control-ssh.ts"), "utf8");
  assert.doesNotMatch(src, /flock -n \/tmp\/co-sync\.lock \$\{cleanRoot\}\/scripts\/deploy\/co-sync\.sh/);
  assert.match(src, /\*\/2 \* \* \* \* \$\{cleanRoot\}\/scripts\/deploy\/co-sync\.sh >> \/tmp\/co-sync\.log 2>&1/);
});

test("0.178.0 adds auto-backup, auto-replication, snapshotId, and per-DB status in server-control-agent.mjs", () => {
  const ag = fs.readFileSync(path.join(repoRoot, "web", "scripts", "server-control-agent.mjs"), "utf8");
  assert.match(ag, /function generateSnapshotId\(\)/);
  assert.match(ag, /function writeDbReplicationStatus\(dataRoot, dbId, entry\)/);
  assert.match(ag, /synced snapshot \$\{snapshotId\} ->/);
  assert.match(ag, /async function ensureAutoBackupAndReplication\(root, dataRoot\)/);
  assert.match(ag, /backupIntervalMinutes/);
  assert.match(ag, /replicationIntervalSec/);
  assert.match(ag, /await ensureAutoBackupAndReplication\(root, dataRoot\);/);
});

test("0.178.0 wires 3-tier MySQL config mirror and Database & Storage status/fix UI", () => {
  const cfgR = fs.readFileSync(path.join(repoRoot, "web", "src", "app", "api", "admin", "server-control", "config", "route.ts"), "utf8");
  assert.match(cfgR, /saveServerControlConfigToMysqlAsync\(updated\)/);

  const ovR = fs.readFileSync(path.join(repoRoot, "web", "src", "app", "api", "admin", "server-control", "overview", "route.ts"), "utf8");
  assert.match(ovR, /readServerControlConfigFromMysqlAsync/);
  assert.match(ovR, /replicationStatusByDb/);

  const ui = fs.readFileSync(path.join(repoRoot, "web", "src", "components", "admin", "server-control-panel.tsx"), "utf8");
  assert.match(ui, /replicationStatusByDb/);
  assert.match(ui, /Retry Catch-Up/);
  assert.match(ui, /Full Resync/);
  assert.match(ui, /Detail Logs/);
});
