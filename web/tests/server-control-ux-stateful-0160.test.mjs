import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.160.0 version bump and commands outbox logging", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.168.0");

  const cmdRoute = fs.readFileSync(path.join(root, "src/app/api/admin/server-control/commands/route.ts"), "utf8");
  assert.match(cmdRoute, /enqueueReplicationEvent/);
  assert.match(cmdRoute, /replication\.full_sync/);
  assert.match(cmdRoute, /storage\.clone_empty/);
  assert.match(cmdRoute, /redis\.clone_empty/);
});

test("0.160.0 UI merges SOT into Database & Storage, unifies Add Resource modal, and makes Tunnel buttons stateful", () => {
  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");

  // SOT removed from NAV_GROUPS and merged inside Database & Storage
  assert.doesNotMatch(ui, /key:\s*"sot",\s*label:\s*"SOT & Backup Matrix"/);
  assert.match(ui, /Failover SOT Priority Order/);
  assert.match(ui, /Backup Matrix \(Group A &amp; B\)/);
  assert.match(ui, /DB Sync &amp; Replication Log/);

  // Redundant lower cards removed
  assert.doesNotMatch(ui, /Databases \(MySQL \/ PostgreSQL\)<\/h2>/);
  assert.doesNotMatch(ui, /Redis Cache \(Fail-Open\)<\/h2>/);

  // Unified Add Resource modal + info modal + labels
  assert.match(ui, /\+ Add Resource/);
  assert.match(ui, /Resource type selector/);
  assert.match(ui, /resourceInfoModal/);
  assert.match(ui, /Panduan Konfigurasi Resource/);

  // Stateful Tunnel & Failover buttons
  assert.match(ui, /!tunnelLive \?/);
  assert.match(ui, /!isActive \?/);
  assert.match(ui, /Serving Live DNS/);

  // Scheduler VPS Background Services & Logs enrichment
  assert.match(ui, /VPS Background Services/);
  assert.match(ui, /co-sync\.sh/);
  assert.match(ui, /Command status filter/);
});
