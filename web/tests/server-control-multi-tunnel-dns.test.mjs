import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("server-control-store supports per-node tunnelTarget and encrypted cfTunnelToken", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/server-control-store.ts"), "utf8");
  assert.match(src, /tunnelTarget\?: string;/);
  assert.match(src, /cfTunnelTokenEnc\?: string;/);
  assert.match(src, /hasCfTunnelToken: Boolean\(cfTunnelTokenEnc\)/);
  assert.match(src, /agentTokenEnc, agentTokenHash, cfTunnelTokenEnc, \.\.\.rest/);
});

test("server-control-queue and agent support dynamic dns.switch_active", () => {
  const qSrc = fs.readFileSync(path.join(webRoot, "src/lib/server-control-queue.ts"), "utf8");
  const aSrc = fs.readFileSync(path.join(webRoot, "scripts/server-control-agent.mjs"), "utf8");
  assert.match(qSrc, /"dns\.switch_active"/);
  assert.match(aSrc, /case "dns\.switch_active":/);
  assert.match(aSrc, /api\.cloudflare\.com\/client\/v4\/zones/);
});

test("server-control-panel removes global Restart Web (VPS 1) buttons and uses dynamic per-node DNS switch", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.doesNotMatch(src, /Restart Web \(VPS 1\)/);
  assert.doesNotMatch(src, /dns\.failover_vps1/);
  assert.doesNotMatch(src, /dns\.failover_vps2/);
  assert.match(src, /dns\.switch_active/);
  assert.match(src, /Global DNS &amp; Manual Failover/);
  assert.match(src, /Per-Node Tunnel &amp; Failover Controls/);
  assert.match(src, /Tunnel Target/);
});
