import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.167.0 removes daemon checkboxes and Provision Cron from Nodes & Network and adds per-node git override", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.176.0");

  const ui = fs.readFileSync(path.join(root, "src/components/admin/server-control-panel.tsx"), "utf8");
  assert.doesNotMatch(ui, /Provision Cron/);
  assert.match(ui, /Open Cron &amp; Daemons/);
  assert.match(ui, /Override Git Repo URL/);
  assert.match(ui, /Override Branch/);
  assert.match(ui, /gitRepo\?: \{ url: string; branch: string; hasPat\?: boolean; pat\?: string; clearPat\?: boolean \};/);
});
