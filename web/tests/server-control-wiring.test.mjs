import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");

test("sync-mysql-backup and server-control-agent resolve root from script location", () => {
  for (const name of ["scripts/sync-mysql-backup.mjs", "scripts/server-control-agent.mjs"]) {
    const src = fs.readFileSync(path.join(webRoot, name), "utf8");
    assert.ok(src.includes("fileURLToPath(import.meta.url)"), `${name} must use fileURLToPath`);
    assert.ok(src.includes('path.resolve(scriptDir, "../..")'), `${name} must resolve repo root from scriptDir`);
  }
});

test("u3-storage mirrors server-control-config.json", () => {
  const u3 = fs.readFileSync(path.join(webRoot, "src/lib/u3-storage.ts"), "utf8");
  assert.ok(u3.includes("uploadServerControlConfigToU3"));
  assert.ok(u3.includes("downloadServerControlConfigFromU3"));
  const route = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/config/route.ts"), "utf8");
  assert.ok(route.includes("uploadServerControlConfigToU3"));
  assert.ok(route.includes("downloadServerControlConfigFromU3"));
  assert.ok(route.includes("appendTrafficLog"));
});

test("scheduled-jobs-runner enforces schedulerPolicy globalPaused and disabledJobIds", () => {
  const runner = fs.readFileSync(path.join(webRoot, "scripts/scheduled-jobs-runner.mjs"), "utf8");
  assert.ok(runner.includes("readSchedulerPolicy"));
  assert.ok(runner.includes("policy.globalPaused"));
  assert.ok(runner.includes("policy.disabledJobIds"));
});

test("server-control-agent executes real replication catch_up and overview uses redis cache", () => {
  const agent = fs.readFileSync(path.join(webRoot, "scripts/server-control-agent.mjs"), "utf8");
  assert.ok(agent.includes("replication-outbox.json"));
  assert.ok(agent.includes("--tables="));
  const ov = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/overview/route.ts"), "utf8");
  assert.ok(ov.includes("redisCacheGet"));
  assert.ok(ov.includes("redisCacheSet"));
});

test("server-control-panel renders Nodes, Object Storages, Cloudflare Token, and Catch-Up controls", () => {
  const ui = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.ok(ui.includes("Server Nodes (VPS)"));
  assert.ok(ui.includes("Object Storages (U3 / S3 / R2 / MinIO)"));
  assert.ok(ui.includes("Cloudflare Zone ID"));
  assert.ok(ui.includes("Catch-Up Outbox"));
});
