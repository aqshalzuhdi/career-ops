import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

test("0.172.1 bumps web/package.json version", () => {
  const pkg = JSON.parse(read("web/package.json"));
  assert.equal(pkg.version, "0.174.0");
});

test("0.172.1 wires evaluateConnectivityAlerts in overview route", () => {
  const ov = read("web/src/app/api/admin/server-control/overview/route.ts");
  assert.match(ov, /evaluateConnectivityAlerts/);
  assert.match(ov, /offlineNodes/);
  assert.match(ov, /offlineDatabases/);
});

test("0.172.1 distinguishes Username vs Password in GIT_ASKPASS", () => {
  const ssh = read("web/src/lib/server-control-ssh.ts");
  assert.match(ssh, /case "\$1" in \*Username\*\)/);
  assert.match(ssh, /x-access-token/);
});

test("0.172.1 exposes sock.authorized status in checkHttpsCert and SecurityHygienePanel", () => {
  const sec = read("web/src/lib/server-control-security.ts");
  assert.match(sec, /sock\.authorized/);
  assert.match(sec, /authorizationError/);

  const ui = read("web/src/components/admin/server-control-managed-sections.tsx");
  assert.match(ui, /c\.authorized === false/);
});
