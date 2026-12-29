import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("server-control-store collects full per-database live metrics and removes hardcoded c167/0369 prefixes", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/server-control-store.ts"), "utf8");
  assert.match(src, /export interface DatabaseLiveMetrics/);
  assert.match(src, /Bytes_sent/);
  assert.match(src, /Bytes_received/);
  assert.match(src, /Slow_queries/);
  assert.match(src, /function matchesNodeHostname/);
  assert.match(src, /buildMysqlSslOptions\(db\.sslMode, db\.caCertPemEnc\)/);
  assert.doesNotMatch(src, /\bbuildSslOptions\(/);
  assert.doesNotMatch(src, /c167/);
  assert.doesNotMatch(src, /0369/);
});

test("server-control-agent uses active primary DB options and writes MySQL node heartbeats", () => {
  const src = fs.readFileSync(path.join(webRoot, "scripts/server-control-agent.mjs"), "utf8");
  assert.match(src, /function resolveActiveMysqlOptions/);
  assert.match(src, /const connOpts = resolveActiveMysqlOptions\(dataRoot\)/);
  assert.match(src, /co_server_node_heartbeats/);
});

test("scheduler API returns agentHeartbeats from co_server_node_heartbeats", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/scheduler/route.ts"), "utf8");
  assert.match(src, /co_server_node_heartbeats/);
  assert.match(src, /agentHeartbeats/);
});

test("server-control-panel removes c167/0369 hardcoding, adds Revoke Token, Claimed By, and Live Database Metrics", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.doesNotMatch(src, /c167/);
  assert.doesNotMatch(src, /0369/);
  assert.match(src, /Revoke Token/);
  assert.match(src, /Claimed By/);
  assert.match(src, /Live Database Metrics/);
  assert.match(src, /Egress:/);
  assert.match(src, /Ingress:/);
});
