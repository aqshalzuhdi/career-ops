import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { clampExploreInterval, isBuildLockActive } from "../scripts/portal-explorer-worker.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");

test("Explorer worker: clamps interval safely between 15m and 10080m", () => {
  assert.equal(clampExploreInterval(undefined), 360);
  assert.equal(clampExploreInterval(0), 360);
  assert.equal(clampExploreInterval(-5), 360);
  assert.equal(clampExploreInterval(5), 15);
  assert.equal(clampExploreInterval(120), 120);
  assert.equal(clampExploreInterval(99999), 10080);
});

test("Explorer worker: honors /tmp/co-sync.building build lock", () => {
  const tmpLock = path.join(os.tmpdir(), `co-sync-test-${Date.now()}.building`);
  assert.equal(isBuildLockActive(tmpLock), false);
  fs.writeFileSync(tmpLock, "1", "utf8");
  try {
    assert.equal(isBuildLockActive(tmpLock), true);
  } finally {
    fs.unlinkSync(tmpLock);
  }
});

test("Explorer worker: enforces Error Trace, Traffic Log, automation_error webhook, and no hardcoded backoffice URL", () => {
  const src = fs.readFileSync(path.join(WEB_ROOT, "scripts/portal-explorer-worker.mjs"), "utf8");
  assert.equal(src.includes("/tmp/co-sync.building"), true);
  assert.equal(src.includes("co_error_logs"), true);
  assert.equal(src.includes("co_traffic_logs"), true);
  assert.equal(src.includes('"automation_error"'), true);
  assert.equal(src.includes('"job_discovered"'), true);
  assert.equal(src.includes("validateSafeExternalUrl"), true);
  assert.equal(src.includes("decryptVaultSecret"), true);
  assert.equal(src.includes("backoffice.asal.my.id"), false);
  assert.equal(/Math\.random\(/.test(src), false);
});

test("Schema: explore_interval_minutes & next_explore_at present with safe ALTER", () => {
  const mysqlSrc = fs.readFileSync(path.join(WEB_ROOT, "src/lib/mysql-db.ts"), "utf8");
  assert.equal(mysqlSrc.includes("explore_interval_minutes INT NOT NULL DEFAULT 360"), true);
  assert.equal(mysqlSrc.includes("next_explore_at BIGINT NULL"), true);
  assert.equal(mysqlSrc.includes("SHOW COLUMNS FROM co_portal_credentials LIKE 'explore_interval_minutes'"), true);
});
