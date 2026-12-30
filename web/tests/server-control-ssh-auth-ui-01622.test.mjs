import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.162.2 ssh helper supports key PEM and sshpass -e env without password in argv", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.175.2");

  const ssh = fs.readFileSync(path.join(root, "src/lib/server-control-ssh.ts"), "utf8");
  assert.match(ssh, /async function runSshRemote\(/);
  assert.match(ssh, /SSHPASS: validated\.secret/);
  assert.match(ssh, /"-e", "ssh"/);
  assert.match(ssh, /no private key provided/);
});

test("0.162.2 UI exposes SSH authType selector and secret input in SSH Provisioning bar", () => {
  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(ui, /aria-label="SSH auth type"/);
  assert.match(ui, /Key \(PEM\)/);
  assert.match(ui, /Paste SSH Private Key/);
  assert.match(ui, /SSH Password saved/);
  assert.match(ui, /Wajib isi key\/password lalu Save Config\./);
});
