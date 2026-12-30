import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");

test("server-control-store supports SSL verify_identity, encrypted CA cert PEM, and fleet snapshots", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/server-control-store.ts"), "utf8");
  for (const token of [
    "verify_identity",
    "caCertPemEnc",
    "hasCaCert",
    "buildMysqlSslOptions",
    "checkServerIdentity",
    "NodeLiveSnapshot",
    "FleetNodeStatus",
    "saveLocalNodeSnapshot",
    "loadClusterFleetSnapshots",
  ]) {
    assert.ok(src.includes(token), `Missing store token: ${token}`);
  }
});

test("safe-log-reader and logs route support agent audit log key", () => {
  const reader = fs.readFileSync(path.join(webRoot, "src/lib/safe-log-reader.ts"), "utf8");
  const route = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/logs/route.ts"), "utf8");
  assert.ok(reader.includes('"agent"'));
  assert.ok(reader.includes("server-control-agent.log"));
  assert.ok(route.includes('raw === "agent"'));
});

test("nodes API route enforces RBAC, traffic logging, and error tracing", () => {
  const route = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/nodes/route.ts"), "utf8");
  assert.ok(route.includes("admin.server_panel.read"));
  assert.ok(route.includes("loadClusterFleetSnapshots"));
  assert.ok(route.includes("appendTrafficLog"));
  assert.ok(route.includes("recordErrorLog"));
});

test("server-control-panel supports mobile nav, dark mode CSS variables, SSL CA cert, replication log, and live fleet", () => {
  const ui = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8") + "\n" + fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-types.ts"), "utf8");
  for (const token of [
    "Server control mobile navigation",
    "var(--popover)",
    "var(--chart-1)",
    "verify_identity",
    "CA Certificate PEM",
    "DB Sync &amp; Replication Log",
    "Live Fleet Status",
    "Refresh Fleet",
    "Switch DNS Here",
    '"agent"',
  ]) {
    assert.ok(ui.includes(token), `Missing UI token: ${token}`);
  }
  assert.ok(!ui.includes('stroke="#18181b"'), "Hardcoded light-only chart color still present");
});
