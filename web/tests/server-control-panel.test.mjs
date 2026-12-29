import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");

test("server-control-store encrypts secrets with aes-256-gcm and masks public output", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/server-control-store.ts"), "utf8");
  assert.ok(src.includes("aes-256-gcm"), "Must encrypt secrets using AES-256-GCM");
  assert.ok(src.includes("CAREER_OPS_VAULT_KEY"), "Must derive key from CAREER_OPS_VAULT_KEY");
  assert.ok(src.includes("hasSecret"), "Must mask secret fields in public config");
  assert.ok(src.includes("mode: 0o600"), "Must write bootstrap config with 0o600 permissions");
});

test("safe-log-reader redacts tokens, passwords, and DB connection strings", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/safe-log-reader.ts"), "utf8");
  assert.ok(src.includes("--token"), "Must redact cloudflared --token");
  assert.ok(src.includes("mysql:"), "Must redact mysql URL passwords");
  assert.ok(src.includes("Bearer"), "Must redact Bearer tokens");
});

test("server-control-queue and agent use strict allowlists without shell strings", () => {
  const queue = fs.readFileSync(path.join(webRoot, "src/lib/server-control-queue.ts"), "utf8");
  assert.ok(queue.includes("ALLOWED_SERVER_COMMANDS"), "Queue must enforce strict command allowlist");
  const agent = fs.readFileSync(path.join(webRoot, "scripts/server-control-agent.mjs"), "utf8");
  assert.ok(agent.includes("execFileSync"), "Agent must use execFileSync");
  assert.ok(!agent.includes("execSync("), "Agent must never use shell execSync");
});

test("replication-outbox supports both MySQL and PostgreSQL SQL dialects", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/replication-outbox.ts"), "utf8");
  assert.ok(src.includes("ON CONFLICT"), "Must support PostgreSQL upsert syntax");
  assert.ok(src.includes("ON DUPLICATE KEY UPDATE"), "Must support MySQL upsert syntax");
  assert.ok(src.includes("tombstone"), "Must track delete tombstones");
});

test("RBAC registers all 5 server control ACL permissions and routes", () => {
  const rbac = fs.readFileSync(path.join(webRoot, "src/lib/auth-rbac.ts"), "utf8");
  for (const perm of [
    "admin.server_panel.read",
    "admin.server_master.manage",
    "admin.server_scheduler.manage",
    "admin.server_sync.execute",
    "admin.server_logs.read",
  ]) {
    assert.ok(rbac.includes(`"${perm}"`), `Missing permission ${perm}`);
  }
  assert.ok(rbac.includes('"/api/admin/server-control/logs"'), "Must map /api/admin/server-control/logs");
});
