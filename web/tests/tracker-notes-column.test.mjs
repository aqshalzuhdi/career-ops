import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ensureTrackerNotesColumn,
  TRACKER_DEFAULT_HEADER,
} from "../src/lib/tracker-notes-column.mjs";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("ensureTrackerNotesColumn upgrades 8-col and URL-header trackers and is idempotent", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "co-notes-"));
  try {
    const file8 = path.join(dir, "apps8.md");
    fs.writeFileSync(
      file8,
      "# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report |\n|---|------|---------|------|-------|--------|-----|--------|\n| 1 | 2026-12-18 | Acme | Dev | 4/5 | Evaluated | - | [001](reports/001.md) |\n",
      "utf8",
    );
    const r1 = ensureTrackerNotesColumn(file8);
    assert.equal(r1.changed, true);
    const out1 = fs.readFileSync(file8, "utf8");
    assert.match(out1, /\| Report \| Notes \|/);
    assert.match(out1, /\|--------\|-------\|/);
    assert.match(out1, /\[001\]\(reports\/001\.md\) \| \|/);

    const r2 = ensureTrackerNotesColumn(file8);
    assert.equal(r2.changed, false);
    assert.equal(r2.reason, "exists");

    const fileUrl = path.join(dir, "apps-url.md");
    fs.writeFileSync(
      fileUrl,
      "# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report | URL |\n|---|------|---------|------|-------|--------|-----|--------|-----|\n| 1 | 2026-12-18 | Beta | Eng | 4/5 | Evaluated | - | [001](reports/001.md) | https://example.com |\n",
      "utf8",
    );
    assert.equal(ensureTrackerNotesColumn(fileUrl).changed, true);
    assert.match(fs.readFileSync(fileUrl, "utf8"), /\| URL \| Notes \|/);
    assert.match(fs.readFileSync(fileUrl, "utf8"), /https:\/\/example\.com \| \|/);

    assert.deepEqual(ensureTrackerNotesColumn(path.join(dir, "missing.md")), { changed: false, reason: "missing" });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("auth-rbac seeds Notes column and report-persist runs ensureTrackerNotesColumn before merge-tracker", () => {
  assert.match(TRACKER_DEFAULT_HEADER, /\| Notes \|$/);
  const auth = fs.readFileSync(join(webRoot, "src/lib/auth-rbac.ts"), "utf8");
  assert.match(auth, /TRACKER_DEFAULT_HEADER/);
  assert.match(auth, /ensureTrackerNotesColumn\(appsPath\)/);
  const persist = fs.readFileSync(join(webRoot, "src/lib/report-persist.mjs"), "utf8");
  assert.match(persist, /ensureTrackerNotesColumn\(path\.join\(root, "data", "applications\.md"\)\)/);
});
