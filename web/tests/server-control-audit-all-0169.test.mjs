import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("0.169.0 bumps web/package.json version", () => {
  const pkg = JSON.parse(read("web/package.json"));
  assert.equal(pkg.version, "0.175.1");
});

test("0.169.0 quick wins: node-scoped Redis cache, 4 extra log keys, and SSH clone_repo", () => {
  const overview = read("web/src/app/api/admin/server-control/overview/route.ts");
  assert.match(overview, /server_overview_telemetry:\$\{currentNodeId\}/);

  const safeLog = read("web/src/lib/safe-log-reader.ts");
  for (const key of ["worker", "scheduler", "watchdog", "failover"]) {
    assert.ok(safeLog.includes(`"${key}"`), `safe-log-reader missing ${key}`);
  }

  const logsRoute = read("web/src/app/api/admin/server-control/logs/route.ts");
  for (const key of ["worker", "scheduler", "watchdog", "failover"]) {
    assert.ok(logsRoute.includes(`"${key}"`), `logs/route.ts missing ${key}`);
  }

  const provisionRoute = read("web/src/app/api/admin/server-control/nodes/provision/route.ts");
  assert.match(provisionRoute, /activeSshOps/);
  assert.match(provisionRoute, /action === "clone_repo"/);
  assert.match(provisionRoute, /buildGitCloneCommand/);
});

test("0.169.0 real clone workers & chunked MySQL pagination in agent", () => {
  const agent = read("web/scripts/server-control-agent.mjs");
  assert.match(agent, /async function runStorageCloneEmpty/);
  assert.match(agent, /ListObjectsV2Command/);
  assert.match(agent, /GetObjectCommand/);
  assert.match(agent, /PutObjectCommand/);
  assert.match(agent, /async function runRedisCloneEmpty/);
  assert.match(agent, /SCAN/);
  assert.match(agent, /const BATCH_SIZE = 500;/);
  assert.match(agent, /LIMIT \? OFFSET \?/);
  assert.ok(!agent.includes("run via S3 sync worker"), "storage stub must be removed");
  assert.ok(!agent.includes("ready for RESP key copy"), "redis stub must be removed");
});

test("0.169.0 MySQL-backed replication outbox helpers & route wiring", () => {
  const outbox = read("web/src/lib/replication-outbox.ts");
  assert.match(outbox, /co_replication_outbox/);
  assert.match(outbox, /export async function enqueueReplicationEventAsync/);
  assert.match(outbox, /export async function listReplicationEventsAsync/);
  assert.match(outbox, /export async function getReplicationLagSummaryAsync/);

  const repRoute = read("web/src/app/api/admin/server-control/replication/route.ts");
  assert.match(repRoute, /getReplicationLagSummaryAsync/);
  assert.match(repRoute, /listReplicationEventsAsync/);
});

test("0.169.0 extracts shared types and wires UI log buttons + Clone/Pull Repo button", () => {
  const typesFile = read("web/src/components/admin/server-control-types.ts");
  assert.match(typesFile, /export type CronFileKey/);
  assert.match(typesFile, /export type ViewKey/);
  assert.match(typesFile, /export const ALLOWED_LOG_KEYS/);
  assert.match(typesFile, /export interface ReplicationEventItem/);

  const panel = read("web/src/components/admin/server-control-panel.tsx");
  assert.match(panel, /from "\.\/server-control-types"/);
  assert.match(panel, /ALLOWED_LOG_KEYS\.map/);
  assert.match(panel, /action: "clone_repo"/);
  assert.match(panel, /Clone \/ Pull Repo \(SSH\)/);
});
