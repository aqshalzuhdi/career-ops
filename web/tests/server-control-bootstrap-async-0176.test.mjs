import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");

test("0.176.0 bumps web/package.json version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "web", "package.json"), "utf8"));
  assert.equal(pkg.version, "0.178.1");
});

test("0.176.0 registers node.bootstrap in server-control-queue with progress updater", () => {
  const src = fs.readFileSync(path.join(repoRoot, "web", "src", "lib", "server-control-queue.ts"), "utf8");
  assert.match(src, /"node\.bootstrap"/);
  assert.match(src, /export async function updateServerCommandProgressAsync/);
});

test("0.176.0 runs bootstrap_node asynchronously via co_server_commands with Error Trace, Audit Log, Traffic Log, and Alert", () => {
  const route = fs.readFileSync(
    path.join(repoRoot, "web", "src", "app", "api", "admin", "server-control", "nodes", "provision", "route.ts"),
    "utf8",
  );
  assert.match(route, /enqueueServerCommandAsync\(/);
  assert.match(route, /updateServerCommandProgressAsync\(/);
  assert.match(route, /status:\s*202/);
  assert.match(route, /queued:\s*true/);
  assert.match(route, /appendBootstrapAuditLog\(/);
  assert.match(route, /redactBootstrapDetail\(/);
  assert.match(route, /category:\s*"error_trace"/);
  assert.match(route, /recordErrorLog\(/);
  assert.match(route, /sendAlertNotification\(/);

  const ui = fs.readFileSync(path.join(repoRoot, "web", "src", "components", "admin", "server-control-panel.tsx"), "utf8");
  assert.match(ui, /if \(data\.queued && data\.commandId\)/);
  assert.match(ui, /Bootstrap Queued/);
});
