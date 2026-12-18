import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");

test("scripts/deploy/u3-sync-users.mjs covers pipeline-cv-refs, runs, and tombstones", () => {
  const src = readFileSync(join(repoRoot, "scripts/deploy/u3-sync-users.mjs"), "utf8");
  assert.match(src, /"\.career-ops-web\/pipeline-cv-refs\/"/);
  assert.match(src, /"\.career-ops-web\/runs\/"/);
  assert.match(src, /tombstones\/\$\{username\}\.json/);
  assert.match(src, /--dry-run/);
});

test("co-u3-sync.sh and co-cron-setup.sh wire background U3 sync cleanly", () => {
  const sh = readFileSync(join(repoRoot, "scripts/deploy/co-u3-sync.sh"), "utf8");
  assert.match(sh, /\/tmp\/co-sync\.building/);
  assert.match(sh, /u3-sync-users\.mjs/);

  const cron = readFileSync(join(repoRoot, "scripts/deploy/co-cron-setup.sh"), "utf8");
  assert.match(cron, /U3_SYNC_CRON=/);
  assert.match(cron, /co-u3-sync\.sh/);
  assert.match(cron, /co-u3-sync\.lock/);
});
