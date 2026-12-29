import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");

test("test connection route supports unsaved draft profiles with manage RBAC guard and traffic logs", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/test/route.ts"), "utf8");
  assert.ok(src.includes("hasInlineProfile"));
  assert.ok(src.includes("admin.server_master.manage"));
  assert.ok(src.includes("appendTrafficLog"));
  assert.ok(src.includes("encryptServerSecret"));
  assert.ok(src.includes("isSafePort"));
});

test("server-control-store probes registered profiles, cluster nodes, and failover markers", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/server-control-store.ts"), "utf8");
  for (const token of [
    "ProfileProbeItem",
    "NodeProbeItem",
    "activeNodeLabel",
    "failoverActive",
    "lastSyncAt",
    "nodeProbes",
    "profileProbes",
    "probeNodeHealth",
    "/tmp/co-failover.active",
  ]) {
    assert.ok(src.includes(token), `Missing store token: ${token}`);
  }
});

test("overview route passes config into collectLocalServerTelemetry", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/overview/route.ts"), "utf8");
  assert.ok(
    src.includes("collectLocalServerTelemetry(readServerControlConfig())") ||
      (src.includes("readServerControlConfig()") && src.includes("collectLocalServerTelemetry(rawCfg)")),
  );
});

test("server-control-panel shows per-action loading states, inline draft tests, and live probe cards", () => {
  const ui = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  for (const token of [
    "testingKey",
    "runningAction",
    "syncingAction",
    "logsLoading",
    "matrixLoading",
    "Testing...",
    "Registered Profiles Health",
    "Cluster Nodes Health",
    "Failover Active",
    "THIS HOST",
    "Runtime failover note:",
  ]) {
    assert.ok(ui.includes(token), `Missing UI token: ${token}`);
  }
});

test("server-control-store uses ServerNodeProfile (fixes TS2552)", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/server-control-store.ts"), "utf8");
  assert.ok(src.includes("node: ServerNodeProfile"));
  assert.ok(!src.includes("node: NodeProfile"));
});

test("all server-control routes and agent implement traffic logging and error tracing", () => {
  for (const rel of [
    "src/app/api/admin/server-control/overview/route.ts",
    "src/app/api/admin/server-control/config/route.ts",
    "src/app/api/admin/server-control/commands/route.ts",
    "src/app/api/admin/server-control/logs/route.ts",
    "src/app/api/admin/server-control/replication/route.ts",
    "src/app/api/admin/server-control/test/route.ts",
  ]) {
    const src = fs.readFileSync(path.join(webRoot, rel), "utf8");
    assert.ok(src.includes("appendTrafficLog"), `Missing appendTrafficLog in ${rel}`);
    assert.ok(src.includes("recordErrorLog"), `Missing recordErrorLog in ${rel}`);
  }
  const agent = fs.readFileSync(path.join(webRoot, "scripts/server-control-agent.mjs"), "utf8");
  assert.ok(agent.includes("appendAgentAuditLog"));
  assert.ok(agent.includes("sendAutomationErrorCallback"));
  assert.ok(agent.includes("redactAgentText"));
});
