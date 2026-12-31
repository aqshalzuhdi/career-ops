import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");

test("0.178.1 bumps web/package.json version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "web", "package.json"), "utf8"));
  assert.equal(pkg.version, "0.178.1");
});

test("0.178.1 matches live header hostname for Live Fleet LIVE/THIS HOST and Cron & Daemons scheduler badge", () => {
  const ui = fs.readFileSync(path.join(repoRoot, "web", "src", "components", "admin", "server-control-panel.tsx"), "utf8");
  assert.match(ui, /const matchedByHeaderHost = Boolean\(liveHeaderHost\) && Boolean\(snapHost\) && liveHeaderHost === snapHost;/);
  assert.match(ui, /const effectiveFreshness = isThisHost \? "live" : item\.freshness;/);
  assert.match(ui, /const localCronRunning = isLocalServingNode && Boolean\(telemetry\?\.services\?\.find\(\(s\) => s\.name === "cron"\)\?\.running\);/);
  assert.match(ui, /Local co-run loop active/);
});
