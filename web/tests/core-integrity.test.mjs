import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(WEB_ROOT, "..");

const ALLOWED_DIR_PREFIXES = ["web/", "scripts/deploy/", "users/"];
const ALLOWED_EXACT_FILES = new Set([
  "scripts/mysql-queue-worker.mjs",
  "scripts/mysql-schema.sql",
  "scripts/migrate-files-to-mysql.mjs",
  "scripts/migrate-files-to-u3.mjs",
  "ui-server.mjs",
  "start-tunnel.sh",
  ".ui-master-config.json",
  ".ui-roles.json",
  ".ui-users.json",
  "env.mysql.example",
  "env.u3.example",
  "README.en.md",
]);

function normalizePath(p) {
  return String(p || "").trim().replace(/\\/g, "/").replace(/^\.\/+/, "");
}

function isAllowedCustomPath(rawPath) {
  const p = normalizePath(rawPath);
  if (!p) return true;
  if (ALLOWED_EXACT_FILES.has(p)) return true;
  if (ALLOWED_DIR_PREFIXES.some((prefix) => p.startsWith(prefix))) return true;
  if (!p.includes("/") && /^career-ops-.*\.patch$/.test(p)) return true;
  return false;
}

function getModifiedFiles() {
  try {
    const out = execFileSync("git", ["status", "--porcelain", "-uall"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      windowsHide: true,
    });
    return out
      .split("\n")
      .map((line) => line.trimEnd())
      .filter(Boolean)
      .map((line) => {
        const raw = line.slice(3).trim();
        const arrow = raw.indexOf(" -> ");
        return normalizePath(arrow >= 0 ? raw.slice(arrow + 4) : raw);
      });
  } catch {
    return [];
  }
}

function buildAiReadyReport(files) {
  let diffStat = "";
  let diffExcerpt = "";
  try {
    diffStat = execFileSync("git", ["diff", "--stat", "--", ...files], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      windowsHide: true,
    }).trim();
  } catch {
    diffStat = "(git diff --stat tidak tersedia)";
  }
  try {
    const rawDiff = execFileSync("git", ["diff", "--", ...files], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    diffExcerpt = rawDiff.length > 3000 ? `${rawDiff.slice(0, 3000)}\n... [truncated]` : rawDiff;
  } catch {
    diffExcerpt = "(git diff tidak tersedia)";
  }

  const rollbackCmds = files.map((f) => `  git checkout -- "${f}"`).join("\n");
  return [
    "",
    "=== CORE INTEGRITY GUARD FAILED ===",
    "Terdeteksi perubahan pada file core (di luar blacklist custom web/):",
    ...files.map((f) => `  - ${f}`),
    "",
    "--- git diff --stat ---",
    diffStat || "(tidak ada tracked diff / file untracked baru)",
    "",
    "--- Cuplikan git diff ---",
    diffExcerpt || "(tidak ada diff teks)",
    "",
    "--- Rollback Cepat ---",
    rollbackCmds,
    "",
    "Jika perubahan ini memang disengaja (update core upstream), jalankan dengan:",
    "  ALLOW_CORE_CHANGES=1 npm test",
    "==================================",
  ].join("\n");
}

test("Core Integrity Guard: tidak ada perubahan file core tanpa ALLOW_CORE_CHANGES=1", (t) => {
  if (process.env.ALLOW_CORE_CHANGES === "1") {
    t.diagnostic("ALLOW_CORE_CHANGES=1 aktif: pengecekan perubahan file core dilewati.");
    return;
  }
  const changed = getModifiedFiles();
  const coreChanged = changed.filter((f) => !isAllowedCustomPath(f));
  assert.equal(coreChanged.length, 0, coreChanged.length > 0 ? buildAiReadyReport(coreChanged) : undefined);
});

test("Contract Check: cv-templates.mjs menyediakan export yang dipakai web/src/lib/core/cv-template.mjs", () => {
  const file = path.join(REPO_ROOT, "cv-templates.mjs");
  assert.equal(fs.existsSync(file), true, "cv-templates.mjs tidak ditemukan di root repo.");
  const src = fs.readFileSync(file, "utf8");
  for (const sig of [
    "export function resolveTemplate(",
    "export function DEFAULT_USER_TEMPLATES_DIR(",
    "export function listTemplates(",
    "export function validateTemplate(",
  ]) {
    assert.equal(src.includes(sig), true, `Kontrak export hilang di cv-templates.mjs: ${sig}`);
  }
});

test("Contract Check: generate-pdf.mjs dan scan.mjs tersedia di root repo", () => {
  for (const rel of ["generate-pdf.mjs", "scan.mjs"]) {
    const abs = path.join(REPO_ROOT, rel);
    assert.equal(fs.existsSync(abs), true, `File core wajib hilang: ${rel}`);
    const stat = fs.statSync(abs);
    assert.equal(stat.size > 1000, true, `File core tampak kosong/rusak: ${rel}`);
  }
});

test("Contract Check: file modes/*.md inti yang dirujuk web/ tersedia", () => {
  for (const rel of ["modes/pdf.md", "modes/apply.md", "modes/oferta.md", "modes/_markets.md", "modes/cover.md"]) {
    const abs = path.join(REPO_ROOT, rel);
    assert.equal(fs.existsSync(abs), true, `File mode wajib hilang: ${rel}`);
  }
});
