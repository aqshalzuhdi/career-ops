import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.175.0 bumps web/package.json version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.178.0");
});

test("0.175.0 adds full fresh-VPS bootstrap SSH builders without copying .env.agent blindly", () => {
  const ssh = fs.readFileSync(path.join(root, "src/lib/server-control-ssh.ts"), "utf8");
  assert.match(ssh, /export function buildPrerequisitesInstallCommand\(/);
  assert.match(ssh, /setup_22\.x/);
  assert.match(ssh, /export function buildBootstrapEnvCommand\(/);
  assert.match(ssh, /item\.fileKey === "\.env\.agent"/);
  assert.match(ssh, /CAREER_OPS_NODE_ID=\$\{safeId\}/);
  assert.match(ssh, /export function buildTunnelStartCommand\(/);
  assert.match(ssh, /export function buildBootstrapBuildAndStartCommand\(/);
  assert.match(ssh, /npm ci/);
  assert.match(ssh, /NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack/);
});

test("0.175.0 wires bootstrap_node action in provision route and Edit Node modal", () => {
  const route = fs.readFileSync(path.join(root, "src/app/api/admin/server-control/nodes/provision/route.ts"), "utf8");
  assert.match(route, /if \(action === "bootstrap_node"\)/);
  assert.match(route, /buildPrerequisitesInstallCommand/);
  assert.match(route, /buildGitCloneCommand/);
  assert.match(route, /buildBootstrapEnvCommand/);
  assert.match(route, /buildBootstrapBuildAndStartCommand/);
  assert.match(route, /buildTunnelStartCommand/);
  assert.match(route, /provisionNodeCrontab/);

  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(ui, /action: "bootstrap_node"/);
  assert.match(ui, /Bootstrap Node \(Full Setup\)/);
  assert.match(ui, /setBootstrapResult/);
});
