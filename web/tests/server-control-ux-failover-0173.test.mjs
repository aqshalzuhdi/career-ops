import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("0.173.0 bumps web/package.json version", () => {
  const pkg = JSON.parse(read("web/package.json"));
  assert.equal(pkg.version, "0.174.0");
});

test("0.173.0 implements auto-failover helper and wires into overview route", () => {
  const fo = read("web/src/lib/server-control-failover.ts");
  assert.match(fo, /export async function tryAutoFailoverPrimary/);
  assert.match(fo, /testDatabaseProfileConnection/);
  assert.match(fo, /testObjectStorageProfileConnection/);
  assert.match(fo, /testRedisProfileConnection/);

  const ov = read("web/src/app/api/admin/server-control/overview/route.ts");
  assert.match(ov, /tryAutoFailoverPrimary\("database"/);
  assert.match(ov, /tryAutoFailoverPrimary\("object_storage"/);
  assert.match(ov, /tryAutoFailoverPrimary\("redis"/);
});

test("0.173.0 persists activeNodeId in dns.switch_active and removes block from Jobs & Queue Logs", () => {
  const agent = read("web/scripts/server-control-agent.mjs");
  assert.match(agent, /activeNodeId persisted/);

  const sch = read("web/src/app/api/admin/server-control/scheduler/route.ts");
  assert.ok(!sch.includes('action === "block"'), "block action must be removed from scheduler route");
  assert.match(sch, /localCronActive/);

  const cmd = read("web/src/app/api/admin/server-control/commands/route.ts");
  assert.match(cmd, /cancelPendingServerCommandAsync/);

  const panel = read("web/src/components/admin/server-control-panel.tsx");
  assert.ok(!panel.includes('runJobQueueAction("block"'), "block button must be removed from Jobs & Queue Logs");
  assert.match(panel, /Job Detail:/);
});

test("0.173.0 converts .env form to modal with explicit labels, search, pagination, and detail modal", () => {
  const managed = read("web/src/components/admin/server-control-managed-sections.tsx");
  assert.match(managed, /\+ Add Env Key/);
  assert.match(managed, /envModalOpen/);
  assert.match(managed, /backupSearch/);
  assert.match(managed, /envSearch/);
  assert.match(managed, /detailModal/);
});
