import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.173.1 bumps web/package.json version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.173.2");
});

test("0.173.1 hardens tryAutoFailoverPrimary (same engine, 2x consecutive failures, co_users > 0)", () => {
  const fo = fs.readFileSync(path.join(root, "src/lib/server-control-failover.ts"), "utf8");
  assert.match(fo, /const FAILOVER_CONSECUTIVE_THRESHOLD = 2;/);
  assert.match(fo, /export function resetFailoverFailures\(/);
  assert.match(fo, /d\.engine === targetEngine/);
  assert.match(fo, /async function verifyMysqlCandidateHasUsers\(/);
  assert.match(fo, /SELECT COUNT\(\*\) AS cnt FROM co_users/);
  assert.match(fo, /await verifyMysqlCandidateHasUsers\(c\)/);
  assert.match(fo, /reason: "awaiting_confirmation"/);

  const ov = fs.readFileSync(path.join(root, "src/app/api/admin/server-control/overview/route.ts"), "utf8");
  assert.match(ov, /resetFailoverFailures\("database", activeDbId\)/);
  assert.match(ov, /resetFailoverFailures\("object_storage", activeStorageId\)/);
  assert.match(ov, /resetFailoverFailures\("redis", activeRedisId\)/);
});

test("0.173.1 fixes JSON serialization and column-count mismatch in runMysqlAsyncReplication", () => {
  const agent = fs.readFileSync(path.join(root, "scripts/server-control-agent.mjs"), "utf8");
  assert.match(agent, /const normalizeMysqlParam = \(val, isJsonCol\) =>/);
  assert.match(agent, /SHOW COLUMNS FROM /);
  assert.match(agent, /const cols = dstColMap\.size > 0 \? srcCols\.filter\(\(c\) => dstColMap\.has\(c\)\) : srcCols;/);
  assert.match(agent, /const safePkCols = pkCols\.filter\(\(c\) => cols\.includes\(c\)\);/);
  assert.match(agent, /normalizeMysqlParam\(row\[c\], jsonCols\.has\(c\)\)/);
});
