import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");

test("globals.css defines dark-mode-safe CSS variable aliases for tooltips and chart tokens", () => {
  const css = fs.readFileSync(path.join(webRoot, "src/app/globals.css"), "utf8");
  for (const token of [
    "--popover: var(--surface);",
    "--popover-foreground: var(--fg);",
    "--foreground: var(--fg);",
    "--primary: var(--brand);",
    "--muted-foreground: var(--faint);",
  ]) {
    assert.ok(css.includes(token), `Missing CSS alias token: ${token}`);
  }
});

test("server-control-panel replaces broken bg-muted and text-muted-foreground with real semantic tokens", () => {
  const ui = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.ok(!ui.includes("bg-muted"), "Broken dark-mode bg-muted still present");
  assert.ok(!ui.includes("text-muted-foreground"), "Broken dark-mode text-muted-foreground still present");
  for (const token of [
    "bg-surface-hover",
    "text-faint",
    "bg-brand-soft",
    "text-brand-text",
    "border-brand-border",
    "bg-success-soft",
    "bg-warning-soft",
    "bg-destructive-soft",
    "bg-info-soft",
    "var(--chart-1)",
    "var(--chart-2)",
    "var(--chart-3)",
    "coCpuGrad",
    "coMemGrad",
    "coDiskGrad",
    "HudCorners",
    "Active infrastructure telemetry",
    "Active Database",
    "Active Object Storage",
    "Active Redis Cache",
    "activeMysqlSource",
    "activeStorageSource",
    "strokeDashoffset",
  ]) {
    assert.ok(ui.includes(token), `Missing semantic dark-mode UI token: ${token}`);
  }
});

test("scheduler telemetry API and per-VPS worker start/stop/restart controls are wired", () => {
  const queue = fs.readFileSync(path.join(webRoot, "src/lib/server-control-queue.ts"), "utf8");
  const agent = fs.readFileSync(path.join(webRoot, "scripts/server-control-agent.mjs"), "utf8");
  const route = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/scheduler/route.ts"), "utf8");
  const ui = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  for (const act of ["worker.start", "worker.stop", "worker.restart"]) {
    assert.ok(queue.includes(`"${act}"`), `Missing queue action: ${act}`);
    assert.ok(agent.includes(`"${act}"`), `Missing agent action: ${act}`);
    const shortAct = act.split(".")[1];
    assert.ok(ui.includes(`"${act}"`) || ui.includes(`syncWorkerAndCron("${shortAct}"`), `Missing UI action: ${act}`);
  }
  for (const token of ["co_scheduler_heartbeat", "co_job_queue", "co_job_runs", "appendTrafficLog", "recordErrorLog"]) {
    assert.ok(route.includes(token), `Missing scheduler route token: ${token}`);
  }
  for (const token of ["Pending", "Active Workers", "Apply &amp; Start Selected", "Restart Selected", "Stop Selected", "Jobs &amp; Queue Logs"]) {
    assert.ok(ui.includes(token), `Missing scheduler UI token: ${token}`);
  }
});
