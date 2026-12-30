import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.164.0 persists active primary per segment, fixes redis badge and replication log fields", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.174.2");

  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(ui, /async function persistActivePrimary\(/);
  assert.match(ui, /persistActivePrimary\("database", p\.id, p\.name\)/);
  assert.match(ui, /persistActivePrimary\("storage", s\.id, s\.name\)/);
  assert.match(ui, /persistActivePrimary\("redis", r\.id, r\.name\)/);
  assert.match(ui, /Boolean\(config\.activePrimaryRedisId\) && config\.activePrimaryRedisId === r\.id && r\.enabled !== false/);
  assert.match(ui, /ev\.updatedAt \|\| ev\.createdAt/);
  assert.match(ui, /ev\.op \|\| ev\.operation/);
});

test("0.164.0 splits Automation into Cron & Daemons and Jobs & Queue Logs with search, pagination, and Sync All Daemons", () => {
  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.match(ui, /label: "Cron & Daemons"/);
  assert.match(ui, /label: "Jobs & Queue Logs"/);
  assert.match(ui, /key: "jobs_logs"/);
  assert.match(ui, /1-Click Setup All|Sync All Daemons/);
  assert.match(ui, /Search job ID, worker, owner, error\.\.\./);
});
