import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUTH_RBAC_PATH = path.resolve(__dirname, "../src/lib/auth-rbac.ts");

test("RBAC Contract: ACL admin.core_update.* lengkap", () => {
  const src = fs.readFileSync(AUTH_RBAC_PATH, "utf8");
  for (const perm of [
    '"admin.core_update.read"',
    '"admin.core_update.apply"',
    '"admin.core_update.delete"',
  ]) {
    assert.equal(src.includes(perm), true, `Permission wajib hilang di auth-rbac.ts: ${perm}`);
  }
});

test("RBAC Contract: mutasi /api/admin/core-update/rules & export wajib admin.core_update.apply", () => {
  const src = fs.readFileSync(AUTH_RBAC_PATH, "utf8");
  assert.equal(
    src.includes('if (pathname.startsWith("/api/admin/core-update/export")) return "admin.core_update.apply";'),
    true,
    "Mapping ACL /api/admin/core-update/export tidak sesuai.",
  );
  assert.equal(
    src.includes('if (pathname.startsWith("/api/admin/core-update/rules")) return isRead ? "admin.core_update.read" : "admin.core_update.apply";'),
    true,
    "Mapping ACL /api/admin/core-update/rules tidak sesuai.",
  );
  assert.equal(
    src.includes('if (pathname.startsWith("/api/admin/core-update/history/") && m === "DELETE") return "admin.core_update.delete";'),
    true,
    "Mapping ACL DELETE /api/admin/core-update/history/ tidak sesuai.",
  );
});
