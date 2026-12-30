import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("0.171.0 bumps web/package.json version", () => {
  const pkg = JSON.parse(read("web/package.json"));
  assert.equal(pkg.version, "0.171.0");
});

test("0.171.0 fixes PAT exposure, bash precedence, and adds healthcheck loop in SSH builders", () => {
  const ssh = read("web/src/lib/server-control-ssh.ts");
  assert.ok(!ssh.includes("https://x-access-token:${cleanPat}@"), "PAT must not be embedded in remote URL");
  assert.match(ssh, /http\.extraHeader=Authorization: Basic/);
  assert.match(ssh, /remote set-url origin/);
  assert.match(ssh, /\(pkill -9 -f "\[u\]i-server\.mjs" \|\| true\)/);
  assert.match(ssh, /http:\/\/127\.0\.0\.1:3090\/api\/health/);
});

test("0.171.0 uploads backups to U3/S3 without LIMIT 50000 truncation and supports download", () => {
  const u3 = read("web/src/lib/u3-storage.ts");
  assert.match(u3, /export async function uploadDbBackupToU3/);
  assert.match(u3, /export async function downloadDbBackupFromU3/);
  assert.match(u3, /export async function deleteDbBackupFromU3/);

  const bk = read("web/src/lib/server-control-backups.ts");
  assert.ok(!bk.includes("LIMIT 50000"), "LIMIT 50000 truncation must be removed");
  assert.match(bk, /const BACKUP_BATCH_SIZE = 500;/);
  assert.match(bk, /uploadDbBackupToU3/);
  assert.match(bk, /readDbBackupArchive/);
  assert.match(bk, /truncated: false/);

  const br = read("web/src/app/api/admin/server-control/backups/route.ts");
  assert.match(br, /searchParams\.get\("download"\)/);
});

test("0.171.0 persists alert cooldowns and evaluates telemetry thresholds automatically", () => {
  const alerts = read("web/src/lib/server-control-alerts.ts");
  assert.match(alerts, /server-control-alerts-cooldowns\.json/);
  assert.match(alerts, /export async function evaluateTelemetryAlerts/);

  const ov = read("web/src/app/api/admin/server-control/overview/route.ts");
  assert.match(ov, /evaluateTelemetryAlerts/);
});

test("0.171.0 adds Download/Delete backup, Edit/Delete env key, and local log filter/highlight/download", () => {
  const managed = read("web/src/components/admin/server-control-managed-sections.tsx");
  assert.match(managed, /backups\?download=/);
  assert.match(managed, /action: "delete", backupId: b\.id/);
  assert.match(managed, /\[row\.key\]: null/);

  const panel = read("web/src/components/admin/server-control-panel.tsx");
  assert.match(panel, /localLogFilter/);
  assert.match(panel, /local-\$\{logKey\}\.log/);
});
