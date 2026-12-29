import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("server-control-panel integrates SweetAlert2 dark-mode popup notifications", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(src, /from "@\/lib\/swal"/);
  assert.match(src, /toastSuccess\("Copied!"/);
  assert.match(src, /toastSuccess\("Config Saved"/);
  assert.match(src, /toastSuccess\("Token Generated"/);
  assert.match(src, /toastError\("Save Failed"/);
});

test("server-control-panel protects unsaved config drafts during background auto-reload", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(src, /configDirtyRef/);
  assert.match(src, /loadOverview\(\{ background: true \}\)/);
  assert.match(src, /Unsaved Draft/);
});

test("server-control-panel renders collapsible crontab tutorial and animated realtime charts", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(src, /Tutorial Pemasangan Crontab Agent/);
  assert.match(src, /grep -v &quot;server-control-agent\.mjs&quot;/);
  assert.match(src, /isAnimationActive animationDuration=\{420\}/);
  assert.match(src, /Live \{autoRefreshSec\}s/);
});

test("overview route uses distributed listServerCommandsAsync", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/overview/route.ts"), "utf8");
  assert.match(src, /listServerCommandsAsync/);
  assert.doesNotMatch(src, /listServerCommands\(\)/);
});

test("replication.full_sync and scheduler heartbeat writer are wired", () => {
  const qSrc = fs.readFileSync(path.join(webRoot, "src/lib/server-control-queue.ts"), "utf8");
  const aSrc = fs.readFileSync(path.join(webRoot, "scripts/server-control-agent.mjs"), "utf8");
  const rSrc = fs.readFileSync(path.join(webRoot, "scripts/scheduled-jobs-runner.mjs"), "utf8");
  const pSrc = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(qSrc, /"replication\.full_sync"/);
  assert.match(aSrc, /case "replication\.full_sync":/);
  assert.match(rSrc, /co_scheduler_heartbeat/);
  assert.match(pSrc, /Full Sync Replica Now/);
  assert.match(pSrc, /POLICY: ACTIVE/);
});
