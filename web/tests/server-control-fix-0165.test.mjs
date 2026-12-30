import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.165.0 readServerControlConfig preserves activePrimary*Ids and redisProfiles", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.165.0");

  const store = fs.readFileSync(path.join(root, "src/lib/server-control-store.ts"), "utf8");
  assert.match(store, /activePrimaryDatabaseId:\s*parsed\.activePrimaryDatabaseId\.trim\(\)/);
  assert.match(store, /activePrimaryStorageId:\s*parsed\.activePrimaryStorageId\.trim\(\)/);
  assert.match(store, /activePrimaryRedisId:\s*parsed\.activePrimaryRedisId\.trim\(\)/);
  assert.match(store, /Array\.isArray\(parsed\.redisProfiles\) \? \{ redisProfiles: parsed\.redisProfiles \} : \{\}/);
});

test("0.165.0 server-control-agent resolves replication outbox events for full_sync and clone commands", () => {
  const agent = fs.readFileSync(path.join(root, "scripts/server-control-agent.mjs"), "utf8");
  assert.match(agent, /function resolveOutboxEventsForCommand\(dataRoot, commandId, status, errorMsg\)/);
  assert.match(agent, /OUTBOX_ACTIONS\.has\(action\)\)\s*resolveOutboxEventsForCommand\(dataRoot, cmdId, "applied"\)/);
  assert.match(agent, /OUTBOX_ACTIONS\.has\(action\)\)\s*resolveOutboxEventsForCommand\(dataRoot, cmdId, "failed", msg\)/);
  assert.match(agent, /OUTBOX_ACTIONS\.has\(cmd\.action\)\)\s*resolveOutboxEventsForCommand\(dataRoot, cmd\.id, "applied"\)/);
});

test("0.165.0 scheduler API supports real retry/cancel/block and UI cleanly separates Cron & Daemons from Jobs & Queue Logs", () => {
  const route = fs.readFileSync(path.join(root, "src/app/api/admin/server-control/scheduler/route.ts"), "utf8");
  assert.match(route, /export async function POST\(/);
  assert.match(route, /\["retry", "cancel", "block"\]\.includes\(action\)/);
  assert.match(route, /ORDER BY started_at DESC LIMIT 100/);

  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.doesNotMatch(ui, /aria-label="Scheduler queue summary"/);
  assert.doesNotMatch(ui, /<h2 className="mb-3 text-sm font-medium text-foreground">Recent Worker Job Runs<\/h2>/);
  assert.match(ui, /config\.redis\.enabled && config\.redis\.host/);
  assert.match(ui, /Daemons &amp; Cron Controls \(Per-VPS\)/);
  assert.match(ui, /1-Click Setup All/);
  assert.match(ui, /runJobQueueAction\("retry", run\.jobId\)/);
  assert.match(ui, /runJobQueueAction\("cancel", run\.jobId\)/);
  assert.match(ui, /runJobQueueAction\("block", run\.jobId\)/);
});
