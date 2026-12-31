import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");

test("0.175.2 bumps web/package.json version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "web", "package.json"), "utf8"));
  assert.equal(pkg.version, "0.177.0");
});

test("0.175.2 resolves activePrimaryDatabaseId from server-control-config.json in writeSchedulerHeartbeat", () => {
  const src = fs.readFileSync(path.join(repoRoot, "web", "scripts", "scheduled-jobs-runner.mjs"), "utf8");
  assert.match(src, /import crypto from "node:crypto";/);
  assert.match(src, /path\.join\(root, "\.env\.agent"\)/);
  assert.match(src, /function resolveActivePrimaryMysqlOptions\(root\)/);
  assert.match(src, /cfg\?\.activePrimaryDatabaseId/);
  assert.match(src, /const opts = resolveActivePrimaryMysqlOptions\(root\);/);
  assert.match(src, /\[scheduler\] heartbeat skipped: no active primary MySQL config/);
});
