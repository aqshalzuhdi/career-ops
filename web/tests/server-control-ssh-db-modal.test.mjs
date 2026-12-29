import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

test("package.json bumped to 0.159.0", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.version, "0.159.0");
});

test("server-control-ssh.ts uses execFile without shell interpolation and supports idempotent marker blocks", () => {
  const src = read("src/lib/server-control-ssh.ts");
  assert.match(src, /execFile/);
  assert.doesNotMatch(src, /exec\(/);
  assert.match(src, /# BEGIN career-ops:/);
  assert.match(src, /# END career-ops:/);
  assert.match(src, /sanitizeCronFiles/);
  assert.match(src, /mergeManagedCronBlock/);
  assert.match(src, /testSshConnection/);
  assert.match(src, /provisionNodeCrontab/);
  assert.match(src, /co-crontab-backup-/);
  assert.match(src, /whoami/);
});

test("nodes/provision API enforces auth, RBAC, and supports test_ssh, provision_cron, generate_and_register", () => {
  const src = read("src/app/api/admin/server-control/nodes/provision/route.ts");
  assert.match(src, /withApiAuth/);
  assert.match(src, /admin\.server_master\.manage/);
  assert.match(src, /test_ssh/);
  assert.match(src, /provision_cron/);
  assert.match(src, /generate_and_register/);
  assert.match(src, /recordErrorLog/);
  assert.match(src, /appendTrafficLog/);
});

test("server-control-store.ts supports SSH config, cronFiles auto-toggle, and multi-profile Redis", () => {
  const src = read("src/lib/server-control-store.ts");
  assert.match(src, /interface NodeSshConfig/);
  assert.match(src, /interface RedisProfile/);
  assert.match(src, /activePrimaryRedisId/);
  assert.match(src, /redisProfiles/);
  assert.match(src, /getNormalizedRedisProfiles/);
  assert.match(src, /getActiveRedisProfile/);
  assert.match(src, /Auto-toggle co-sync when switching node between Primary and Failover/);
  assert.match(src, /filter\(\(f\) => f !== "co-sync"\)/);
});

test("redis-cache.ts reads active Redis profile via getActiveRedisProfile", () => {
  const src = read("src/lib/redis-cache.ts");
  assert.match(src, /getActiveRedisProfile\(readServerControlConfig\(\)\)/);
});

test("queue and agent allowlist storage.clone_empty and redis.clone_empty", () => {
  const q = read("src/lib/server-control-queue.ts");
  const a = read("scripts/server-control-agent.mjs");
  assert.match(q, /"storage\.clone_empty"/);
  assert.match(q, /"redis\.clone_empty"/);
  assert.match(a, /"storage\.clone_empty"/);
  assert.match(a, /"redis\.clone_empty"/);
  assert.match(a, /case "storage\.clone_empty":/);
  assert.match(a, /case "redis\.clone_empty":/);
});

test("server-control-panel.tsx includes Database & Storage rename, modal Add/Edit, mini charts, Clone from Primary, Node/Cluster combobox, and SSH provisioning UI", () => {
  const ui = read("src/components/admin/server-control-panel.tsx");
  assert.match(ui, /label: "Database & Storage"/);
  assert.match(ui, /Dashboard node or cluster filter/);
  assert.match(ui, /\+ Add Database/);
  assert.match(ui, /\+ Add Storage/);
  assert.match(ui, /\+ Add Redis/);
  assert.match(ui, /Clone from Primary/);
  assert.match(ui, /Set Active Primary/);
  assert.match(ui, /resourceModal/);
  assert.match(ui, /SSH Provisioning/);
  assert.match(ui, /Test SSH/);
  assert.match(ui, /Provision Cron/);
  assert.match(ui, /server-control-agent/);
  assert.match(ui, /co-sync/);
});
