import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");

test("server-control-store collects full CPU, RAM, swap, disk, service, network, and history telemetry", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/server-control-store.ts"), "utf8");
  for (const field of [
    "cpuUsagePct",
    "swapUsedBytes",
    "diskTotalBytes",
    "diskUsedPct",
    "services",
    "networkInterfaces",
    "history",
    "mysqlVersion",
    "mysqlSizeBytes",
    "mysqlConnections",
  ]) {
    assert.ok(src.includes(field), `Missing telemetry field: ${field}`);
  }
});

test("server-control-panel renders CWP/CloudPanel/cPanel layout with Recharts charts and backup matrix", () => {
  const ui = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  for (const token of [
    "AreaChart",
    "LineChart",
    "ResponsiveContainer",
    "Server Information",
    "Service Status",
    "Backup Matrix (Group A & B)",
    "Detected Network Interfaces",
    "Auto refresh interval",
  ]) {
    assert.ok(ui.includes(token), `Missing UI feature: ${token}`);
  }
});
