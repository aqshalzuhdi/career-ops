import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.163.2 agent loads all env files including web/.env.local before MySQL poll and falls back when vault key is missing", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.168.0");

  const agent = fs.readFileSync(path.join(root, "scripts/server-control-agent.mjs"), "utf8");
  assert.match(agent, /function loadAgentEnvFiles\(root\)/);
  assert.match(agent, /path\.join\(root, "web", "\.env\.local"\)/);
  assert.match(agent, /path\.join\(root, "\.env\.mysql"\)/);
  assert.match(agent, /loadAgentEnvFiles\(root\);\s+const connOpts = resolveActiveMysqlOptions\(dataRoot\);/);
  assert.match(agent, /falling back to \.env\.mysql/);
});
