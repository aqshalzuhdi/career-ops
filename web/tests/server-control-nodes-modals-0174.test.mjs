import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.174.0 bumps web/package.json version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.176.0");
});

test("0.174.0 converts Nodes & Network forms to modals with explicit labels, search, pagination, and fixed Active DNS badge", () => {
  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(ui, /Edit Global DNS/);
  assert.match(ui, /Edit GitHub Repo/);
  assert.match(ui, /\+ Add Node/);
  assert.match(ui, /setDnsModalOpen\(true\)/);
  assert.match(ui, /setGitRepoModalOpen\(true\)/);
  assert.match(ui, /setNodeModal\(/);
  assert.match(ui, /setNodeDetailId\(/);
  assert.match(ui, /DNS != HOST/);
  assert.match(ui, /!config\.tunnel\.activeNodeId && item\.isCurrentHost/);
});

test("0.174.0 adds pagination, detail modal, and cancel action to Command Queue History", () => {
  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(ui, /setCmdDetail\(cmd\)/);
  assert.match(ui, /action: "cancel_command", commandId: cmd\.id/);
  assert.match(ui, /setCmdPage/);
});
