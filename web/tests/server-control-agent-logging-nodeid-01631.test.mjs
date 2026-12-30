import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.163.1 agent logs mysql errors visibly and standardizes remaining console.log lines", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.171.0");

  const agent = fs.readFileSync(path.join(root, "scripts/server-control-agent.mjs"), "utf8");
  assert.match(agent, /mysql poll skipped: missing host\/database\/user/);
  assert.match(agent, /mysql poll failed: \$\{msg\}/);
  assert.match(agent, /no pending local commands/);
  assert.doesNotMatch(agent, /console\.log\(`\[server-control-agent\]/);
});

test("0.163.1 UI displays Node ID badge and Copy ID shortcut in Configure Server Nodes", () => {
  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(ui, /ID: \{node\.id\}/);
  assert.match(ui, /Copy ID/);
});
