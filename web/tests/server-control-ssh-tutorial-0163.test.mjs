import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.163.0 co-sync.sh auto-installs sshpass idempotently for VPS 2 sync", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.178.0");

  const cosync = fs.readFileSync(path.resolve(root, "..", "scripts/deploy/co-sync.sh"), "utf8");
  assert.match(cosync, /ensure_sshpass\(\)/);
  assert.match(cosync, /command -v sshpass/);
  assert.match(cosync, /apt-get install -y -qq sshpass/);
});

test("0.163.0 UI renders collapsible SSH Keypair Provisioning tutorial with Copy shortcuts", () => {
  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(ui, /Tutorial SSH Keypair Provisioning/);
  assert.match(ui, /which ssh-keygen \|\| \(apt-get update && apt-get install -y openssh-client\)/);
  assert.match(ui, /mkdir -p \/root\/\.ssh && chmod 700 \/root\/\.ssh && ssh-keygen -t ed25519 -N "" -f \/root\/\.ssh\/career_ops_provision/);
  assert.match(ui, /cat \/root\/\.ssh\/career_ops_provision\.pub >> \/root\/\.ssh\/authorized_keys/);
  assert.match(ui, /cat \/root\/\.ssh\/career_ops_provision/);
  assert.match(ui, /navigator\.clipboard\?\.writeText\(step\.cmd\)/);
  assert.match(ui, /which sshpass \|\| \(apt-get update && apt-get install -y sshpass\)/);
});
