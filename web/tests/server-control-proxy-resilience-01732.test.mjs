import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

test("0.173.2 bumps web/package.json version", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.version, "0.176.0");
});

test("0.173.2 bypasses proxy DB auth on /api/health and /api/version and guards auth lookups", () => {
  const proxy = fs.readFileSync(path.join(root, "src/proxy.ts"), "utf8");
  assert.match(proxy, /const isHealthOrVersion = pathname === "\/api\/version" \|\| pathname === "\/api\/health";/);
  assert.match(proxy, /if \(!isHealthOrVersion && sid\)/);
  assert.match(proxy, /source: "proxy-auth-cookie"/);
  assert.match(proxy, /source: "proxy-auth-token"/);

  const ver = fs.readFileSync(path.join(root, "src/app/api/version/route.ts"), "utf8");
  assert.match(ver, /if \(sid\)/);
  assert.match(ver, /source: "api-version-auth"/);
});
