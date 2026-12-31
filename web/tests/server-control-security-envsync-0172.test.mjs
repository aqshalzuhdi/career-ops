import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("0.172.0 bumps web/package.json version", () => {
  const pkg = JSON.parse(read("web/package.json"));
  assert.equal(pkg.version, "0.177.0");
});

test("0.172.0 wires alert flags, agent log 10MB rotation, and orphan backup pruning", () => {
  const alerts = read("web/src/lib/server-control-alerts.ts");
  assert.match(alerts, /export async function evaluateConnectivityAlerts/);
  assert.match(alerts, /notifyNodeOffline/);
  assert.match(alerts, /notifyDbOffline/);

  const agent = read("web/scripts/server-control-agent.mjs");
  assert.match(agent, /10 \* 1024 \* 1024/);
  assert.match(agent, /server-control-agent\.log\.1/);

  const bk = read("web/src/lib/server-control-backups.ts");
  assert.match(bk, /const MAX_BACKUP_RETENTION = 100;/);
  assert.match(bk, /notifyBackupFailed/);
  assert.match(bk, /deleteDbBackupFromU3\(old\.u3Key\)/);

  const prov = read("web/src/app/api/admin/server-control/nodes/provision/route.ts");
  assert.match(prov, /notifyDeploy/);
  assert.match(prov, /action === "sync_env"/);
});

test("0.172.0 adds GIT_ASKPASS, buildEnvSyncCommand, SSL expiry & ports audit, and UI panels", () => {
  const ssh = read("web/src/lib/server-control-ssh.ts");
  assert.match(ssh, /GIT_ASKPASS/);
  assert.match(ssh, /export function buildEnvSyncCommand/);

  const secLib = read("web/src/lib/server-control-security.ts");
  assert.match(secLib, /export async function collectSecurityHygieneSnapshot/);
  assert.match(secLib, /X509Certificate/);

  const secRoute = read("web/src/app/api/admin/server-control/security/route.ts");
  assert.match(secRoute, /admin\.server_panel\.read/);

  const managed = read("web/src/components/admin/server-control-managed-sections.tsx");
  assert.match(managed, /notifyNodeOffline/);
  assert.match(managed, /notifyDbOffline/);
  assert.match(managed, /notifyDeploy/);
  assert.match(managed, /notifyBackupFailed/);
  assert.match(managed, /Sync to Node \(SSH\)/);
  assert.match(managed, /export function SecurityHygienePanel/);

  const panel = read("web/src/components/admin/server-control-panel.tsx");
  assert.match(panel, /<SecurityHygienePanel \/>/);
  assert.match(panel, /<BackupsAndEnvPanel nodes=\{config\?\.nodes \|\| \[\]\}/);
});
