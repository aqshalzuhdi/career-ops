import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");

test("server-control-active resolves active primary MySQL and Object Storage profiles without circular imports", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/server-control-active.ts"), "utf8");
  for (const token of [
    "readActivePrimaryDatabaseProfile",
    "readActivePrimaryStorageProfile",
    "buildSslOptionsForProfile",
    "decryptVaultSecret",
    "checkServerIdentity",
    "aes-256-gcm",
  ]) {
    assert.ok(src.includes(token), `Missing token in server-control-active.ts: ${token}`);
  }
  assert.ok(!src.includes("server-control-store"), "Must not import server-control-store to avoid circular deps");
});

test("server-control-store validates and exposes activePrimaryDatabaseId and activePrimaryStorageId", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/server-control-store.ts"), "utf8");
  assert.ok(src.includes("activePrimaryDatabaseId?: string"));
  assert.ok(src.includes("activePrimaryStorageId?: string"));
  assert.ok(src.includes('(d.engine === "mysql" || d.engine === "postgresql") && d.enabled !== false'));
  assert.ok(src.includes("next.activePrimaryStorageId = candidateSt"));
});

test("mysql-db hot-swaps pool gracefully and falls back to .env.mysql", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/mysql-db.ts"), "utf8");
  for (const token of [
    "readActivePrimaryDatabaseProfile",
    "getActiveMysqlSource",
    "__coMysqlPoolKey",
    "prevPool.end()",
    "__coMysqlSchemaReady = undefined",
    "buildPoolOptions()",
  ]) {
    assert.ok(src.includes(token), `Missing token in mysql-db.ts: ${token}`);
  }
});

test("u3-storage separates bootstrap client from hot-swap primary storage client and auto-syncs config", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/lib/u3-storage.ts"), "utf8");
  for (const token of [
    "getBootstrapS3Client",
    "__coU3ClientKey",
    "readActivePrimaryStorageProfile",
    "getActiveStorageSource",
    "syncServerControlConfigFromU3IfStale",
  ]) {
    assert.ok(src.includes(token), `Missing token in u3-storage.ts: ${token}`);
  }
});

test("overview route triggers background U3 config auto-sync and returns active sources", () => {
  const src = fs.readFileSync(path.join(webRoot, "src/app/api/admin/server-control/overview/route.ts"), "utf8");
  assert.ok(src.includes("syncServerControlConfigFromU3IfStale()"));
  assert.ok(src.includes("activeMysqlSource"));
  assert.ok(src.includes("activeStorageSource"));
});

test("server-control-agent pulls U3 config and runs MySQL-to-MySQL async replica worker with SSL", () => {
  const src = fs.readFileSync(path.join(webRoot, "scripts/server-control-agent.mjs"), "utf8");
  for (const token of [
    "pullServerControlConfigFromU3",
    "runMysqlAsyncReplication",
    "buildAgentMysqlSslOptions",
    "decryptVaultSecret",
    "ON DUPLICATE KEY UPDATE",
    "CREATE TABLE IF NOT EXISTS",
    'd.role === "replica"',
    'd.replicationMode === "async_replica"',
  ]) {
    assert.ok(src.includes(token), `Missing token in server-control-agent.mjs: ${token}`);
  }
});

test("server-control-panel renders Set Active Primary, ACTIVE PRIMARY badges, and env fallback buttons", () => {
  const ui = fs.readFileSync(path.join(webRoot, "src/components/admin/server-control-panel.tsx"), "utf8");
  for (const token of [
    "activePrimaryDatabaseId",
    "activePrimaryStorageId",
    "Set Active Primary",
    "ACTIVE PRIMARY",
    "Use Env (.env.mysql)",
    "Use Env (U3_*)",
  ]) {
    assert.ok(ui.includes(token), `Missing UI token: ${token}`);
  }
});
