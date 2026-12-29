import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("server-control-queue uses MySQL co_server_commands with local fallback", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/server-control-queue.ts"), "utf8");
  assert.match(src, /CREATE TABLE IF NOT EXISTS co_server_commands/);
  assert.match(src, /export async function listServerCommandsAsync/);
  assert.match(src, /export async function enqueueServerCommandAsync/);
  assert.match(src, /recordErrorLog/);
});

test("commands and replication routes use async distributed queue helpers", () => {
  const cmdRoute = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/commands/route.ts"), "utf8");
  const repRoute = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/replication/route.ts"), "utf8");
  assert.match(cmdRoute, /listServerCommandsAsync/);
  assert.match(cmdRoute, /enqueueServerCommandAsync/);
  assert.match(repRoute, /enqueueServerCommandAsync/);
});

test("server-control-store encrypts, hashes, and strips node agent tokens in public config", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/server-control-store.ts"), "utf8");
  assert.match(src, /export interface PublicServerNodeProfile/);
  assert.match(src, /encryptServerSecret\(plainToken\)/);
  assert.match(src, /createHash\("sha256"\)/);
  assert.match(src, /agentTokenEnc, agentTokenHash, cfTunnelTokenEnc, \.\.\.rest/);
  assert.match(src, /hasAgentToken: Boolean\(agentTokenHash \|\| agentTokenEnc\)/);
});

test("server-control-agent enforces timingSafeEqual token auth and atomic MySQL command claims", () => {
  const src = fs.readFileSync(path.join(webRoot, "scripts/server-control-agent.mjs"), "utf8");
  assert.match(src, /timingSafeEqual/);
  assert.match(src, /CAREER_OPS_NODE_TOKEN/);
  assert.match(src, /WHERE id = \? AND status = 'pending'/);
  assert.match(src, /processMysqlCommands/);
  assert.match(src, /updateLocalNodeHeartbeat/);
});

test("Nodes & Network UI exposes authMode, token generation, and agent cron bootstrap", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(src, /Generate Token/);
  assert.match(src, /Copy Agent Cron/);
  assert.match(src, /Token Auth \(Recommended\)/);
  assert.match(src, /CAREER_OPS_NODE_TOKEN=/);
});
