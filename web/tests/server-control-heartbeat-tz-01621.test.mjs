import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.162.1 scheduler computes agent heartbeat freshness in MySQL UTC to prevent TZ offline shift", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.173.2");

  const route = fs.readFileSync(path.join(root, "src/app/api/admin/server-control/scheduler/route.ts"), "utf8");
  assert.match(route, /TIMESTAMPDIFF\(SECOND,\s*last_seen_at,\s*UTC_TIMESTAMP\(\)\)\s*AS\s*age_sec/);
  assert.match(route, /DATE_FORMAT\(last_seen_at,\s*'%Y-%m-%dT%H:%i:%sZ'\)\s*AS\s*last_seen_utc/);
  assert.match(route, /ageSec\s*<=\s*180/);
  assert.match(route, /ageSec\s*<=\s*600/);
});
