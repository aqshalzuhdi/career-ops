import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");

test("scheduler-status checks both careerOpsRoot and resolveCodeRoot for .tick", () => {
  const src = fs.readFileSync(path.join(repoRoot, "web", "src", "lib", "scheduler-status.ts"), "utf8");
  assert.match(src, /new Set\(\[careerOpsRoot\(\),\s*resolveCodeRoot\(process\.cwd\(\),\s*process\.env\)\]\)/);
  assert.match(src, /Math\.max\(best,\s*mtime\)/);
  assert.match(src, /\[scheduler-status\] heartbeat read failed:/);
});

test("writeSchedulerHeartbeat loads .env.mysql, uses buildMysqlConnectionOptions, and logs failures", () => {
  const src = fs.readFileSync(path.join(repoRoot, "web", "scripts", "scheduled-jobs-runner.mjs"), "utf8");
  const start = src.indexOf("async function writeSchedulerHeartbeat");
  assert.ok(start !== -1, "writeSchedulerHeartbeat must exist");
  const body = src.slice(start, start + 1800);
  assert.match(body, /loadMysqlEnvFromDisk\(root\)/);
  assert.match(body, /buildMysqlConnectionOptions\(process\.env\)/);
  assert.match(body, /ER_SECURE_TRANSPORT_REQUIRED/);
  assert.match(body, /\[scheduler\] heartbeat write failed:/);
  assert.match(src, /return \{ status: "paused" \};/);
  assert.match(src, /const hbStatus = result\?\.status === "paused" \? "paused" : "ok";/);
});

test("web/package.json version is bumped to 0.175.1", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "web", "package.json"), "utf8"));
  assert.equal(pkg.version, "0.175.1");
});

test("server-control-store detects co-run scheduler loop and fresh tick for Cron Daemon status", () => {
  const src = fs.readFileSync(path.join(repoRoot, "web", "src", "lib", "server-control-store.ts"), "utf8");
  assert.match(src, /const schedulerLoopCount = countMatches\(\/scheduled-jobs-runner\\\.mjs\/\);/);
  assert.match(src, /const tickPath = path\.join\(getDataRoot\(\), "data", "scheduled-jobs\.json\.tick"\);/);
  assert.match(src, /"OS cron daemon \+ co-run loop"/);
  assert.match(src, /"OS cron daemon"/);
  assert.match(src, /"co-run scheduler loop"/);
});
