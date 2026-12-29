import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");

test("next.config.mjs marks playwright packages as serverExternalPackages", () => {
  const cfg = fs.readFileSync(path.join(webRoot, "next.config.mjs"), "utf8");
  assert.ok(cfg.includes('"playwright-core"'));
  assert.ok(cfg.includes('"playwright"'));
});

test("portal-adapters.mjs avoids static literal playwright imports that break Turbopack", () => {
  const src = fs.readFileSync(path.join(webRoot, "scripts/portal-adapters.mjs"), "utf8");
  assert.ok(!src.includes('import("playwright")'));
  assert.ok(!src.includes('import("playwright-core")'));
});
