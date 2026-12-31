import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");

test("0.177.0 bumps web/package.json version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "web", "package.json"), "utf8"));
  assert.equal(pkg.version, "0.178.0");
});

test("0.177.0 fixes NOW() to UTC_TIMESTAMP() and adds stale running command cleanup", () => {
  const src = fs.readFileSync(path.join(repoRoot, "web", "src", "lib", "server-control-queue.ts"), "utf8");
  assert.match(src, /"node\.deploy"/);
  assert.match(src, /"node\.rollback"/);
  assert.match(src, /"node\.clone_repo"/);
  assert.doesNotMatch(src, /completed_at = NOW\(\)/);
  assert.match(src, /export async function cleanupStaleRunningCommandsAsync/);
  assert.match(src, /await cleanupStaleRunningCommandsAsync\(20\);/);
});

test("0.177.0 queues deploy_zero_downtime, rollback_deploy, and clone_repo asynchronously with 202", () => {
  const route = fs.readFileSync(
    path.join(repoRoot, "web", "src", "app", "api", "admin", "server-control", "nodes", "provision", "route.ts"),
    "utf8",
  );
  assert.match(route, /action: "node\.clone_repo"/);
  assert.match(route, /const queueAction = action === "rollback_deploy" \? "node\.rollback" : "node\.deploy";/);
  assert.equal((route.match(/status: 202/g) || []).length >= 3, true);
});

test("0.177.0 adds scheduler disable/enable/run_now handlers, Force Cancel UI, and MySQL config mirror", () => {
  const cmdRoute = fs.readFileSync(
    path.join(repoRoot, "web", "src", "app", "api", "admin", "server-control", "commands", "route.ts"),
    "utf8",
  );
  assert.match(cmdRoute, /action === "force_cancel_command"/);
  assert.match(cmdRoute, /action === "scheduler\.disable_job"/);
  assert.match(cmdRoute, /action === "scheduler\.enable_job"/);
  assert.match(cmdRoute, /action === "scheduler\.run_now"/);
  assert.match(cmdRoute, /saveServerControlConfigToMysqlAsync/);

  const ui = fs.readFileSync(path.join(repoRoot, "web", "src", "components", "admin", "server-control-panel.tsx"), "utf8");
  assert.match(ui, /force_cancel_command/);
  assert.match(ui, /Force Cancel/);

  const cfgMysql = fs.readFileSync(path.join(repoRoot, "web", "src", "lib", "server-control-config-mysql.ts"), "utf8");
  assert.match(cfgMysql, /CREATE TABLE IF NOT EXISTS co_server_control_config/);
  assert.match(cfgMysql, /export async function saveServerControlConfigToMysqlAsync/);
  assert.match(cfgMysql, /export async function readServerControlConfigFromMysqlAsync/);
});
