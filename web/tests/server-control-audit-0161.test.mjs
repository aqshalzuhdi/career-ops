import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.161.0 agent uses standardized log format, fixes server-control-config.json, and supports per-service controls", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.168.0");

  const agent = fs.readFileSync(path.join(root, "scripts/server-control-agent.mjs"), "utf8");
  assert.match(agent, /function agentLog\(/);
  assert.match(agent, /SERVER-CONTROL-AGENT/);
  assert.doesNotMatch(agent, /"server-control\.json"/);
  assert.match(agent, /"server-control-config\.json"/);
  assert.match(agent, /case "service\.start":/);
  assert.match(agent, /case "service\.stop":/);
  assert.match(agent, /case "service\.restart":/);

  const queue = fs.readFileSync(path.join(root, "src/lib/server-control-queue.ts"), "utf8");
  assert.match(queue, /"service\.start"/);
  assert.match(queue, /"service\.stop"/);
  assert.match(queue, /"service\.restart"/);
});

test("0.161.0 UI adds per-service actions, arrow icon SOT controls, merges Tunnel into Nodes & Network", () => {
  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.doesNotMatch(ui, /key:\s*"tunnel",\s*label:\s*"Tunnel & Failover"/);
  assert.match(ui, /Move priority up/);
  assert.match(ui, /Move priority down/);
  assert.match(ui, /service\.start/);
  assert.match(ui, /service\.restart/);
  assert.match(ui, /service\.stop/);
  assert.match(ui, /Active DNS/);
});
