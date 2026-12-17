import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(thisDir, "..");
const repoRoot = path.resolve(webDir, "..");

const DESTRUCTIVE_SQL_PATTERNS = [
  /\bDROP\s+TABLE\b/i,
  /\bDROP\s+DATABASE\b/i,
  /\bTRUNCATE\s+TABLE\b/i,
];

function readRepoFile(relPath) {
  const fullPath = path.join(repoRoot, relPath);
  return fs.readFileSync(fullPath, "utf8");
}

test("Migrate Safety: scripts/migrate-files-to-mysql.mjs punya guard initial_mysql_migration_done, cek existing data, dan --force", () => {
  const src = readRepoFile("scripts/migrate-files-to-mysql.mjs");
  assert.match(src, /initial_mysql_migration_done/, "Harus mengecek dan menyimpan penanda initial_mysql_migration_done di co_meta");
  assert.match(src, /--force/, "Harus mendukung escape hatch eksplisit --force");
  assert.match(src, /SELECT\s+COUNT\(\*\)\s+AS\s+cnt\s+FROM\s+co_users/i, "Harus mengecek data existing co_users sebelum overwrite");
  assert.match(src, /SELECT\s+COUNT\(\*\)\s+AS\s+cnt\s+FROM\s+co_roles/i, "Harus mengecek data existing co_roles sebelum overwrite");
  for (const flag of ["--fresh", "--reset", "--drop", "--wipe", "--truncate"]) {
    assert.ok(src.includes(flag), `Harus memblokir flag destruktif ${flag}`);
  }
});

test("Migrate Safety: scripts/migrate-files-to-mysql.mjs menolak flag --fresh sebelum koneksi DB", () => {
  const scriptPath = path.join(repoRoot, "scripts", "migrate-files-to-mysql.mjs");
  const res = spawnSync(process.execPath, [scriptPath, "--fresh"], {
    cwd: repoRoot,
    encoding: "utf8",
    timeout: 5000,
  });
  assert.notEqual(res.status, 0, "Eksekusi dengan --fresh wajib gagal");
  assert.match(res.stderr, /DITOLAK.*--fresh/i, "Harus menampilkan pesan penolakan flag destruktif");
});

test("Migrate Safety: tidak ada SQL destruktif (DROP TABLE / DROP DATABASE / TRUNCATE TABLE) di script migrate/schema", () => {
  const targets = [
    "scripts/migrate-files-to-mysql.mjs",
    "scripts/migrate-files-to-u3.mjs",
    "scripts/mysql-schema.sql",
    "web/src/lib/mysql-db.ts",
  ];
  for (const relPath of targets) {
    const src = readRepoFile(relPath);
    for (const pattern of DESTRUCTIVE_SQL_PATTERNS) {
      assert.doesNotMatch(
        src,
        pattern,
        `Ditemukan SQL destruktif (${pattern}) di ${relPath}`,
      );
    }
  }
});

test("Migrate Safety: web/package.json prebuild & test:guard menjalankan tests/migrate-safety.test.mjs", () => {
  const pkg = JSON.parse(readRepoFile("web/package.json"));
  const prebuild = String(pkg?.scripts?.prebuild || "");
  const testGuard = String(pkg?.scripts?.["test:guard"] || "");
  assert.ok(
    prebuild.includes("tests/migrate-safety.test.mjs"),
    "prebuild wajib menjalankan tests/migrate-safety.test.mjs",
  );
  assert.ok(
    testGuard.includes("tests/migrate-safety.test.mjs"),
    "test:guard wajib menjalankan tests/migrate-safety.test.mjs",
  );
});
