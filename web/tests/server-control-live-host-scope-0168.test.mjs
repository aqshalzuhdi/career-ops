import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.168.0 resolves current node ID from .env.agent globally in co-run.sh and server-control-store.ts", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.178.0");

  const corun = fs.readFileSync(path.resolve(root, "..", "scripts/deploy/co-run.sh"), "utf8");
  assert.match(corun, /Load \.env\.agent globally/);

  const store = fs.readFileSync(path.join(root, "src/lib/server-control-store.ts"), "utf8");
  assert.match(store, /function readNodeIdFromAgentEnv\(\)/);
  assert.match(store, /if \(envNodeId\) return node\.id\.toLowerCase\(\) === envNodeId;/);
});

test("0.168.0 Cluster Node Scope prefers live serving host over stale tunnel.activeNodeId", () => {
  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(ui, /const liveHostFleet = fleet\.find\(\(f\) => f\.isCurrentHost\);/);
  assert.match(ui, /effectiveActiveId = liveHostFleet\?\.node\.id/);
  assert.match(ui, /Active Node \(Auto · \{effectiveActiveId\}\)/);
  assert.match(ui, /liveHostFleet \|\| liveTunnelNode \|\| fleet\.find/);
});
