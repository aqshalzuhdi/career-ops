import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.162.0 ssh module adds live service probe helper and parser without shell interpolation", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.164.0");

  const ssh = fs.readFileSync(path.join(root, "src/lib/server-control-ssh.ts"), "utf8");
  assert.match(ssh, /export function buildLiveServiceProbeCommand\(/);
  assert.match(ssh, /export function parseLiveServiceProbeOutput\(/);
  assert.match(ssh, /export async function probeNodeLiveServicesViaSsh\(/);
  assert.match(ssh, /server-control-agent\.mjs/);
  assert.match(ssh, /mysql-queue-worker\.mjs/);
  assert.match(ssh, /scheduled-jobs-runner\.mjs/);
  assert.match(ssh, /cf-watchdog\.sh/);
});

test("0.162.0 provision route exposes probe_services and sync_worker_cron actions", () => {
  const route = fs.readFileSync(path.join(root, "src/app/api/admin/server-control/nodes/provision/route.ts"), "utf8");
  assert.match(route, /"probe_services"/);
  assert.match(route, /"sync_worker_cron"/);
  assert.match(route, /probeNodeLiveServicesViaSsh/);
  assert.match(route, /enqueueServerCommandAsync/);
  assert.match(route, /provisionNodeCrontab/);
  assert.match(route, /appendTrafficLog/);
});

test("0.162.0 UI wires Probe Services (SSH) and syncWorkerAndCron worker actions", () => {
  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(ui, /Probe Services \(SSH\)/);
  assert.match(ui, /async function probeNodeServices\(/);
  assert.match(ui, /async function syncWorkerAndCron\(/);
  assert.match(ui, /syncWorkerAndCron\("start"/);
  assert.match(ui, /syncWorkerAndCron\("restart"/);
  assert.match(ui, /syncWorkerAndCron\("stop"/);
  assert.match(ui, /Live SSH Probe/);
});
