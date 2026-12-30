import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.166.0 uses safe snapshot updated_at merge for Clone from Primary and supports targetId", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.170.0");

  const agent = fs.readFileSync(path.join(root, "scripts/server-control-agent.mjs"), "utf8");
  assert.match(agent, /async function runMysqlAsyncReplication\(root, dataRoot, tables, targetIdFilter = ""\)/);
  assert.match(agent, /SHOW KEYS FROM/);
  assert.match(agent, /beginTransaction\(\)/);
  assert.match(agent, /srcMs > dstMs/);
  assert.match(agent, /insertedRows/);
  assert.match(agent, /updatedRows/);
  assert.match(agent, /skippedRows/);
});

test("0.166.0 blocks offline Active Primary on backend and hides button on UI", () => {
  const cfgRoute = fs.readFileSync(path.join(root, "src/app/api/admin/server-control/config/route.ts"), "utf8");
  assert.match(cfgRoute, /testDatabaseProfileConnection\(dbProf, 6000\)/);
  assert.match(cfgRoute, /testObjectStorageProfileConnection\(stProf\)/);
  assert.match(cfgRoute, /testRedisProfileConnection\(activeRd, 5000\)/);
  assert.match(cfgRoute, /Cannot set as Active Primary/);

  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(ui, /!isActivePrimary && dbIdx >= 0 && p\.ok/);
  assert.match(ui, /!isPrimary && s\.enabled !== false && probe\?\.ok/);
  assert.match(ui, /!isPrimary && r\.enabled !== false && probe\?\.ok/);
  assert.match(ui, /GitHub Repository \(Global Auto-Clone\)/);
});

test("0.166.0 fixes mysql-queue-worker.mjs path, unifies 8 daemons inside marker block, and adds buildGitCloneCommand", () => {
  const ssh = fs.readFileSync(path.join(root, "src/lib/server-control-ssh.ts"), "utf8");
  assert.doesNotMatch(ssh, /web\/scripts\/mysql-queue-worker\.mjs/);
  assert.match(ssh, /\$\{cleanRoot\}\/scripts\/mysql-queue-worker\.mjs/);
  assert.match(ssh, /"co-failover"/);
  assert.match(ssh, /"co-watchdog"/);
  assert.match(ssh, /"co-u3-sync"/);
  assert.match(ssh, /"co-run"/);
  assert.match(ssh, /export function buildGitCloneCommand\(/);
});
