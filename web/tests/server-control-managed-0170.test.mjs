import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("0.170.0 bumps web/package.json version", () => {
  const pkg = JSON.parse(read("web/package.json"));
  assert.equal(pkg.version, "0.173.2");
});

test("0.170.0 fixes redis-cache.ts RESP parser, TLS secureConnect, and rejectUnauthorized default", () => {
  const redis = read("web/src/lib/redis-cache.ts");
  assert.ok(!redis.includes("split(/(?=[+\-$:])/)"), "regex RESP splitter must be removed");
  assert.match(redis, /function tryParseRespReply/);
  assert.match(redis, /cfg\.tls \? "secureConnect" : "connect"/);
  assert.match(redis, /CO_REDIS_TLS_REJECT_UNAUTHORIZED !== "0"/);
});

test("0.170.0 locks all SSH actions with finally cleanup and pauses polling on hidden tab", () => {
  const prov = read("web/src/app/api/admin/server-control/nodes/provision/route.ts");
  assert.match(prov, /acquiredLockKey/);
  assert.match(prov, /finally \{\s*if \(acquiredLockKey\) activeSshOps\.delete\(acquiredLockKey\);/);
  assert.match(prov, /action === "tail_remote_log"/);
  assert.match(prov, /action === "deploy_zero_downtime"/);
  assert.match(prov, /action === "rollback_deploy"/);

  const panel = read("web/src/components/admin/server-control-panel.tsx");
  assert.match(panel, /document\.hidden/);
  assert.match(panel, /from "\.\/server-control-managed-sections"/);
});

test("0.170.0 adds Alerts, Backup/Restore, and .env Vault Manager modules & RBAC routes", () => {
  const alertsLib = read("web/src/lib/server-control-alerts.ts");
  assert.match(alertsLib, /export async function sendAlertNotification/);
  assert.match(alertsLib, /encryptServerSecret/);

  const alertsRoute = read("web/src/app/api/admin/server-control/alerts/route.ts");
  assert.match(alertsRoute, /admin\.server_master\.manage/);

  const envLib = read("web/src/lib/server-control-env-manager.ts");
  assert.match(envLib, /ALLOWED_ENV_FILES/);
  assert.match(envLib, /export function saveEnvEntries/);
  assert.match(envLib, /export function restoreEnvBackup/);

  const envRoute = read("web/src/app/api/admin/server-control/env/route.ts");
  assert.match(envRoute, /admin\.server_master\.manage/);

  const backupLib = read("web/src/lib/server-control-backups.ts");
  assert.match(backupLib, /export async function createMysqlBackupSnapshot/);
  assert.match(backupLib, /export async function restoreMysqlBackupSnapshot/);
  assert.match(backupLib, /INSERT IGNORE/);

  const backupRoute = read("web/src/app/api/admin/server-control/backups/route.ts");
  assert.match(backupRoute, /admin\.server_master\.manage/);
});

test("0.170.0 adds SSH deploy/rollback/remote log builders and modular UI sections", () => {
  const ssh = read("web/src/lib/server-control-ssh.ts");
  assert.match(ssh, /export function buildRemoteLogTailCommand/);
  assert.match(ssh, /export function buildZeroDowntimeDeployCommand/);
  assert.match(ssh, /export function buildRollbackCommand/);

  const ui = read("web/src/components/admin/server-control-managed-sections.tsx");
  assert.match(ui, /export function AlertsPanel/);
  assert.match(ui, /export function BackupsAndEnvPanel/);
  assert.match(ui, /export function DeployAndRemoteLogsPanel/);
  assert.match(ui, /Download \.log/);
});
