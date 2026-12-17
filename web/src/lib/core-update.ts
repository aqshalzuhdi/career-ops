import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { deleteCorePatchFromU3, uploadCorePatchToU3 } from "@/lib/u3-storage";

export const UPSTREAM_REPO = "career-ops-hq/career-ops";
export const UPSTREAM_BRANCH = "main";
export const MAX_PATCH_FILES = 30;
export const MAX_BULK_RULES = 200;
const FETCH_TIMEOUT_MS = 12_000;
const CACHE_TTL_MS = 600_000;

export const PROTECTED_DIR_PREFIXES = ["web/", "scripts/deploy/", "users/"];
export const PROTECTED_EXACT_FILES = new Set([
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

export type CoreFileStatus = "NEW" | "MODIFIED" | "PROTECTED" | "LOCAL_ONLY";
export type CoreFileCategory = "CLI Script" | "Prompt/Rules" | "Config" | "Docs" | "Custom/Protected" | "Other";
export type CoreUpdateRuleType = "blacklist" | "whitelist";
export type ProtectionSource = "default_blacklist" | "rule_blacklist" | "rule_whitelist" | "none";

export type CoreUpdateRule = {
  pattern: string;
  ruleType: CoreUpdateRuleType;
  note: string | null;
  updatedBy: string | null;
  updatedAt: number;
};

export type CoreFileComparison = {
  path: string;
  status: CoreFileStatus;
  category: CoreFileCategory;
  localSha: string | null;
  upstreamSha: string | null;
  protected: boolean;
  protectionSource: ProtectionSource;
  matchedRule: string | null;
};

export type CoreReleaseInfo = {
  tagName: string;
  name: string;
  publishedAt: string | null;
  body: string;
  htmlUrl: string;
};

export type CoreUpdateComparison = {
  upstreamRepo: string;
  localVersion: string;
  upstreamVersion: string;
  upstreamSha: string;
  hasUpdate: boolean;
  checkedAt: number;
  release: CoreReleaseInfo | null;
  counts: {
    totalCompared: number;
    newFiles: number;
    modifiedFiles: number;
    protectedFiles: number;
    localOnlyFiles: number;
  };
  files: CoreFileComparison[];
};

export type CoreDiffResult = {
  path: string;
  status: "NEW" | "MODIFIED" | "UNCHANGED";
  additions: number;
  deletions: number;
  diff: string;
};

export type CoreUpdateHistoryItem = {
  id: string;
  localVersion: string;
  upstreamVersion: string;
  upstreamSha: string | null;
  selectedFiles: string[];
  stats: { fileCount: number; additions: number; deletions: number; newCount: number; modifiedCount: number };
  patchFilename: string;
  u3Key: string | null;
  patchSizeBytes: number | null;
  createdBy: string | null;
  createdAt: number;
};

export type UpstreamChangelogBundle = {
  changelogExcerpt: string;
  releasesExcerpt: string;
  releaseTags: string[];
};

type UpstreamSnapshot = {
  ts: number;
  version: string;
  sha: string;
  release: CoreReleaseInfo | null;
  tree: Map<string, string>;
};

let cachedSnapshot: UpstreamSnapshot | null = null;

export function resolveRepoRoot(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, "VERSION"))) return cwd;
  const parent = path.resolve(cwd, "..");
  if (fs.existsSync(path.join(parent, "VERSION"))) return parent;
  return cwd;
}

export function normalizeRepoPath(raw: string): string {
  return raw.trim().replace(/\\/g, "/").replace(/^\.\/+/, "");
}

export function normalizeRulePattern(raw: string): string {
  const cleaned = normalizeRepoPath(raw).replace(/^\/+/, "");
  return cleaned;
}

export function isSafeRelativeRepoPath(raw: string): boolean {
  const p = normalizeRepoPath(raw);
  if (!p || p.startsWith("/") || p.includes("\0")) return false;
  const parts = p.split("/");
  return parts.every((part) => part !== "" && part !== "." && part !== "..");
}

export function isSafeRulePattern(raw: string): boolean {
  const p = normalizeRulePattern(raw);
  if (!p || p.includes("\0") || p.length > 191) return false;
  const withoutTrailingSlash = p.endsWith("/") ? p.slice(0, -1) : p;
  if (!withoutTrailingSlash) return false;
  return isSafeRelativeRepoPath(withoutTrailingSlash);
}

export function isDefaultProtectedPath(raw: string): boolean {
  const p = normalizeRepoPath(raw);
  if (PROTECTED_EXACT_FILES.has(p)) return true;
  if (PROTECTED_DIR_PREFIXES.some((prefix) => p.startsWith(prefix))) return true;
  if (!p.includes("/") && /^career-ops-.*\.patch$/.test(p)) return true;
  return false;
}

export function resolveProtectionStatus(
  raw: string,
  rules: CoreUpdateRule[] = [],
): { protected: boolean; source: ProtectionSource; matchedRule: string | null } {
  const p = normalizeRepoPath(raw);
  let matchedExact: CoreUpdateRule | null = null;
  let matchedPrefix: CoreUpdateRule | null = null;

  for (const rule of rules) {
    const pat = normalizeRulePattern(rule.pattern);
    if (!pat) continue;
    if (pat.endsWith("/")) {
      if (p.startsWith(pat)) {
        if (!matchedPrefix || pat.length > matchedPrefix.pattern.length) {
          matchedPrefix = rule;
        }
      }
    } else if (p === pat) {
      matchedExact = rule;
      break;
    }
  }

  const winner = matchedExact || matchedPrefix;
  if (winner) {
    return winner.ruleType === "whitelist"
      ? { protected: false, source: "rule_whitelist", matchedRule: winner.pattern }
      : { protected: true, source: "rule_blacklist", matchedRule: winner.pattern };
  }

  if (isDefaultProtectedPath(p)) {
    return { protected: true, source: "default_blacklist", matchedRule: null };
  }
  return { protected: false, source: "none", matchedRule: null };
}

export function isProtectedCustomPath(raw: string, rules: CoreUpdateRule[] = []): boolean {
  return resolveProtectionStatus(raw, rules).protected;
}

export function classifyCorePath(raw: string, rules: CoreUpdateRule[] = []): CoreFileCategory {
  const p = normalizeRepoPath(raw);
  if (isProtectedCustomPath(p, rules)) return "Custom/Protected";
  if (p.endsWith(".md") || p.startsWith("docs/")) return "Docs";
  if (p.startsWith("modes/") || p.includes("prompt") || p.includes("template")) return "Prompt/Rules";
  if (p.endsWith(".mjs") || p.endsWith(".js") || p.endsWith(".sh") || p.startsWith("scripts/")) return "CLI Script";
  if (
    p === "VERSION" ||
    p.endsWith(".json") ||
    p.endsWith(".yml") ||
    p.endsWith(".yaml") ||
    p.endsWith(".toml") ||
    p.startsWith(".github/")
  ) {
    return "Config";
  }
  return "Other";
}

export function classifyFunctionalDomain(raw: string): string {
  const p = normalizeRepoPath(raw).toLowerCase();
  if (
    p.includes("portal") ||
    p.includes("jobstreet") ||
    p.includes("scan") ||
    p.includes("board") ||
    p.includes("scraper") ||
    p.includes("job-search") ||
    p.includes("linkedin") ||
    p.includes("glints") ||
    p.includes("kalibrr")
  ) {
    return "Job Portals / JobStreet";
  }
  if (
    p.includes("apply") ||
    p.includes("lamaran") ||
    p.includes("submit") ||
    p.includes("cover-letter") ||
    p.includes("outreach") ||
    p.includes("email") ||
    p.includes("batch")
  ) {
    return "Apply / Lamaran";
  }
  if (
    p.includes("template") ||
    p.includes("/cv") ||
    p.includes("cv-") ||
    p.includes("cv.") ||
    p.includes("resume") ||
    p.includes("pdf") ||
    p.includes("render")
  ) {
    return "Templates & CV";
  }
  if (p.startsWith("modes/") || p.includes("prompt") || p.includes("skill") || p.includes("rule")) {
    return "Modes / Prompt";
  }
  if (p.startsWith("scripts/") || p.endsWith(".mjs") || p.endsWith(".js") || p.endsWith(".sh") || p.endsWith(".py") || p.endsWith(".ts")) {
    return "CLI & Scripts";
  }
  if (p === "version" || p.endsWith(".json") || p.endsWith(".yml") || p.endsWith(".yaml") || p.endsWith(".toml") || p.startsWith(".github/")) {
    return "Config";
  }
  if (p.endsWith(".md") || p.startsWith("docs/")) {
    return "Docs";
  }
  return "Lainnya";
}

export async function loadCoreUpdateRules(): Promise<CoreUpdateRule[]> {
  if (!isMysqlEnabled()) return [];
  try {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      `SELECT pattern, rule_type, note, updated_by, updated_at
       FROM co_core_update_rules
       ORDER BY rule_type ASC, pattern ASC`,
    );
    if (!Array.isArray(rows)) return [];
    return (rows as Record<string, unknown>[])
      .map((r) => ({
        pattern: normalizeRulePattern(String(r.pattern || "")),
        ruleType: (String(r.rule_type || "") === "whitelist" ? "whitelist" : "blacklist") as CoreUpdateRuleType,
        note: r.note ? String(r.note) : null,
        updatedBy: r.updated_by ? String(r.updated_by) : null,
        updatedAt: Number(r.updated_at || 0),
      }))
      .filter((r) => Boolean(r.pattern));
  } catch {
    return [];
  }
}

export async function upsertCoreUpdateRule(
  rawPattern: string,
  ruleType: CoreUpdateRuleType,
  note: string | null | undefined,
  actorUsername: string,
): Promise<CoreUpdateRule> {
  const pattern = normalizeRulePattern(rawPattern);
  if (!isSafeRulePattern(pattern)) {
    throw new Error("Pattern path rule tidak valid.");
  }
  if (ruleType !== "blacklist" && ruleType !== "whitelist") {
    throw new Error("Tipe rule harus blacklist atau whitelist.");
  }
  if (!isMysqlEnabled()) {
    throw new Error("MySQL belum aktif sehingga rule dinamis tidak dapat disimpan.");
  }
  const cleanNote = note && note.trim() ? note.trim().slice(0, 255) : null;
  const now = Date.now();
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.query(
    `INSERT INTO co_core_update_rules (pattern, rule_type, note, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       rule_type = VALUES(rule_type),
       note = VALUES(note),
       updated_by = VALUES(updated_by),
       updated_at = VALUES(updated_at)`,
    [pattern, ruleType, cleanNote, actorUsername || "admin", now],
  );
  return {
    pattern,
    ruleType,
    note: cleanNote,
    updatedBy: actorUsername || "admin",
    updatedAt: now,
  };
}

export async function bulkUpsertCoreUpdateRules(
  rawPatterns: string[],
  ruleType: CoreUpdateRuleType,
  note: string | null | undefined,
  actorUsername: string,
): Promise<CoreUpdateRule[]> {
  if (ruleType !== "blacklist" && ruleType !== "whitelist") {
    throw new Error("Tipe rule harus blacklist atau whitelist.");
  }
  const unique = Array.from(new Set(rawPatterns.map(normalizeRulePattern).filter(Boolean)));
  if (unique.length === 0) {
    throw new Error("Pilih minimal 1 file/pattern untuk diperbarui.");
  }
  if (unique.length > MAX_BULK_RULES) {
    throw new Error(`Maksimal ${MAX_BULK_RULES} rule dalam satu aksi bulk.`);
  }
  for (const p of unique) {
    if (!isSafeRulePattern(p)) {
      throw new Error(`Pattern path rule tidak valid: "${p}".`);
    }
  }
  if (!isMysqlEnabled()) {
    throw new Error("MySQL belum aktif sehingga rule dinamis tidak dapat disimpan.");
  }
  const cleanNote = note && note.trim() ? note.trim().slice(0, 255) : null;
  const actor = actorUsername || "admin";
  const now = Date.now();
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const placeholders = unique.map(() => "(?, ?, ?, ?, ?)").join(", ");
  const params: Array<string | number | null> = [];
  for (const p of unique) {
    params.push(p, ruleType, cleanNote, actor, now);
  }
  await pool.query(
    `INSERT INTO co_core_update_rules (pattern, rule_type, note, updated_by, updated_at)
     VALUES ${placeholders}
     ON DUPLICATE KEY UPDATE
       rule_type = VALUES(rule_type),
       note = COALESCE(VALUES(note), note),
       updated_by = VALUES(updated_by),
       updated_at = VALUES(updated_at)`,
    params,
  );
  return unique.map((pattern) => ({
    pattern,
    ruleType,
    note: cleanNote,
    updatedBy: actor,
    updatedAt: now,
  }));
}

export async function bulkDeleteCoreUpdateRules(rawPatterns: string[]): Promise<number> {
  const unique = Array.from(new Set(rawPatterns.map(normalizeRulePattern).filter(Boolean)));
  if (unique.length === 0) return 0;
  if (unique.length > MAX_BULK_RULES) {
    throw new Error(`Maksimal ${MAX_BULK_RULES} rule dalam satu aksi hapus bulk.`);
  }
  if (!isMysqlEnabled()) {
    throw new Error("MySQL belum aktif sehingga rule dinamis tidak dapat dihapus.");
  }
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const placeholders = unique.map(() => "?").join(", ");
  const [res] = await pool.query(`DELETE FROM co_core_update_rules WHERE pattern IN (${placeholders})`, unique);
  const info = res as { affectedRows?: number };
  return Number(info?.affectedRows || 0);
}

export async function deleteCoreUpdateRule(rawPattern: string): Promise<boolean> {
  const pattern = normalizeRulePattern(rawPattern);
  if (!pattern) return false;
  if (!isMysqlEnabled()) {
    throw new Error("MySQL belum aktif sehingga rule dinamis tidak dapat dihapus.");
  }
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [res] = await pool.query("DELETE FROM co_core_update_rules WHERE pattern = ?", [pattern]);
  const info = res as { affectedRows?: number };
  return Number(info?.affectedRows || 0) > 0;
}

export function readLocalVersion(repoRoot = resolveRepoRoot()): string {
  try {
    const raw = fs.readFileSync(path.join(repoRoot, "VERSION"), "utf8");
    return raw.split(/\s+/)[0].trim() || "0.0.0";
  } catch {
    return "0.0.0";
  }
}

export function listLocalTreeShas(repoRoot = resolveRepoRoot()): Map<string, string> {
  const map = new Map<string, string>();
  try {
    const out = execFileSync("git", ["ls-tree", "-r", "HEAD"], {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
    });
    for (const line of out.split("\n")) {
      const tabIdx = line.indexOf("\t");
      if (tabIdx === -1) continue;
      const meta = line.slice(0, tabIdx).split(/\s+/);
      const filePath = line.slice(tabIdx + 1);
      if (meta[1] === "blob" && meta[2] && filePath) {
        map.set(filePath, meta[2]);
      }
    }
  } catch {
  }
  return map;
}

async function fetchWithTimeout(url: string, accept = "application/vnd.github+json"): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "").trim();
  const isGitHubApi = url.startsWith("https://api.github.com/");
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "career-ops-core-update-checker",
        Accept: accept,
        ...(isGitHubApi && token ? { Authorization: `Bearer ${token}` } : {}),
      },
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

function fetchUpstreamTreeViaGit(): { sha: string; tree: Map<string, string> } {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "co-upstream-tree-"));
  try {
    execFileSync(
      "git",
      [
        "clone",
        "--depth=1",
        "--filter=blob:none",
        "--no-checkout",
        "--branch",
        UPSTREAM_BRANCH,
        `https://github.com/${UPSTREAM_REPO}.git`,
        tmpDir,
      ],
      { timeout: 25_000, stdio: "ignore", windowsHide: true },
    );
    const sha = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: tmpDir,
      encoding: "utf8",
      windowsHide: true,
    }).trim();
    const out = execFileSync("git", ["ls-tree", "-r", "HEAD"], {
      cwd: tmpDir,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
    });
    const tree = new Map<string, string>();
    for (const line of out.split("\n")) {
      const tabIdx = line.indexOf("\t");
      if (tabIdx === -1) continue;
      const meta = line.slice(0, tabIdx).split(/\s+/);
      const filePath = line.slice(tabIdx + 1);
      if (meta[1] === "blob" && meta[2] && filePath) {
        tree.set(filePath, meta[2]);
      }
    }
    return { sha: sha.slice(0, 12), tree };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
    }
  }
}

export async function fetchUpstreamSnapshot(forceRefresh = false): Promise<UpstreamSnapshot> {
  if (!forceRefresh && cachedSnapshot && Date.now() - cachedSnapshot.ts < CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  const [treeRes, verRes, relRes] = await Promise.all([
    fetchWithTimeout(`https://api.github.com/repos/${UPSTREAM_REPO}/git/trees/${UPSTREAM_BRANCH}?recursive=1`),
    fetchWithTimeout(`https://raw.githubusercontent.com/${UPSTREAM_REPO}/${UPSTREAM_BRANCH}/VERSION`, "text/plain"),
    fetchWithTimeout(`https://api.github.com/repos/${UPSTREAM_REPO}/releases/latest`).catch(() => null),
  ]);

  let tree = new Map<string, string>();
  let treeSha = "";
  if (treeRes.ok) {
    const treeJson = (await treeRes.json()) as {
      sha?: string;
      tree?: Array<{ path?: string; type?: string; sha?: string }>;
    };
    treeSha = String(treeJson.sha || "").slice(0, 12);
    for (const item of treeJson.tree || []) {
      if (item.type === "blob" && item.path && item.sha) {
        tree.set(item.path, item.sha);
      }
    }
  } else {
    try {
      const gitRes = fetchUpstreamTreeViaGit();
      tree = gitRes.tree;
      treeSha = gitRes.sha;
    } catch (gitErr) {
      if (cachedSnapshot) return cachedSnapshot;
      const hint = treeRes.status === 403 ? " (kemungkinan terkena rate limit GitHub API 60 req/jam; coba set GITHUB_TOKEN di env)" : "";
      throw new Error(
        `Gagal mengambil tree upstream GitHub (HTTP ${treeRes.status})${hint}. Fallback git clone juga gagal: ${gitErr instanceof Error ? gitErr.message : String(gitErr)}`,
      );
    }
  }

  const version = verRes.ok ? (await verRes.text()).split(/\s+/)[0].trim() || "unknown" : "unknown";

  let release: CoreReleaseInfo | null = null;
  if (relRes && relRes.ok) {
    try {
      const rj = (await relRes.json()) as Record<string, unknown>;
      release = {
        tagName: String(rj.tag_name || ""),
        name: String(rj.name || rj.tag_name || ""),
        publishedAt: rj.published_at ? String(rj.published_at) : null,
        body: String(rj.body || ""),
        htmlUrl: String(rj.html_url || `https://github.com/${UPSTREAM_REPO}/releases`),
      };
    } catch {
      release = null;
    }
  }

  const snapshot: UpstreamSnapshot = {
    ts: Date.now(),
    version,
    sha: treeSha,
    release,
    tree,
  };
  cachedSnapshot = snapshot;
  return snapshot;
}

function compareSemverLoose(a: string, b: string): number {
  const pa = a.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i += 1) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da !== db) return da - db;
  }
  return 0;
}

export async function fetchUpstreamChangelogAndReleases(localVersion: string): Promise<UpstreamChangelogBundle> {
  const [changelogRes, releasesRes] = await Promise.all([
    fetchWithTimeout(`https://raw.githubusercontent.com/${UPSTREAM_REPO}/${UPSTREAM_BRANCH}/CHANGELOG.md`, "text/plain").catch(() => null),
    fetchWithTimeout(`https://api.github.com/repos/${UPSTREAM_REPO}/releases?per_page=15`).catch(() => null),
  ]);

  let changelogExcerpt = "";
  if (changelogRes && changelogRes.ok) {
    const raw = await changelogRes.text();
    const sections = raw.split(/\n(?=##\s+)/);
    const kept: string[] = [];
    for (const sec of sections) {
      const m = sec.match(/^##\s+\[?v?([0-9]+\.[0-9]+\.[0-9]+)/i);
      if (!m) {
        if (kept.length === 0) continue;
      } else {
        const ver = m[1];
        if (localVersion && localVersion !== "0.0.0" && compareSemverLoose(ver, localVersion) <= 0) {
          break;
        }
      }
      kept.push(sec.trim());
      if (kept.join("\n\n").length > 8_500) break;
    }
    changelogExcerpt = (kept.length > 0 ? kept.join("\n\n") : raw.slice(0, 6_000)).slice(0, 9_000);
  }

  let releasesExcerpt = "";
  const releaseTags: string[] = [];
  if (releasesRes && releasesRes.ok) {
    try {
      const arr = (await releasesRes.json()) as Array<Record<string, unknown>>;
      if (Array.isArray(arr)) {
        const blocks: string[] = [];
        for (const r of arr) {
          const tag = String(r.tag_name || "").trim();
          const m = tag.match(/v?([0-9]+\.[0-9]+\.[0-9]+)/i);
          if (m && localVersion && localVersion !== "0.0.0" && compareSemverLoose(m[1], localVersion) <= 0) {
            continue;
          }
          releaseTags.push(tag);
          const name = String(r.name || tag);
          const body = String(r.body || "").trim().slice(0, 1_800);
          const date = r.published_at ? String(r.published_at).slice(0, 10) : "";
          blocks.push(`### ${name}${date ? ` (${date})` : ""}\n${body}`);
          if (blocks.join("\n\n").length > 7_500) break;
        }
        releasesExcerpt = blocks.join("\n\n").slice(0, 8_000);
      }
    } catch {
      releasesExcerpt = "";
    }
  }

  return { changelogExcerpt, releasesExcerpt, releaseTags };
}

export async function compareUpstreamWithLocal(
  forceRefresh = false,
  preloadedRules?: CoreUpdateRule[],
): Promise<CoreUpdateComparison> {
  const repoRoot = resolveRepoRoot();
  const localVersion = readLocalVersion(repoRoot);
  const localTree = listLocalTreeShas(repoRoot);
  const [upstream, rules] = await Promise.all([
    fetchUpstreamSnapshot(forceRefresh),
    preloadedRules ? Promise.resolve(preloadedRules) : loadCoreUpdateRules(),
  ]);

  const files: CoreFileComparison[] = [];
  let newFiles = 0;
  let modifiedFiles = 0;
  let protectedFiles = 0;
  let localOnlyFiles = 0;

  for (const [upPath, upSha] of upstream.tree.entries()) {
    const loSha = localTree.get(upPath) || null;
    const prot = resolveProtectionStatus(upPath, rules);
    if (prot.protected) {
      if (loSha !== upSha) {
        protectedFiles += 1;
        files.push({
          path: upPath,
          status: "PROTECTED",
          category: "Custom/Protected",
          localSha: loSha,
          upstreamSha: upSha,
          protected: true,
          protectionSource: prot.source,
          matchedRule: prot.matchedRule,
        });
      }
      continue;
    }
    if (!loSha) {
      newFiles += 1;
      files.push({
        path: upPath,
        status: "NEW",
        category: classifyCorePath(upPath, rules),
        localSha: null,
        upstreamSha: upSha,
        protected: false,
        protectionSource: prot.source,
        matchedRule: prot.matchedRule,
      });
    } else if (loSha !== upSha) {
      modifiedFiles += 1;
      files.push({
        path: upPath,
        status: "MODIFIED",
        category: classifyCorePath(upPath, rules),
        localSha: loSha,
        upstreamSha: upSha,
        protected: false,
        protectionSource: prot.source,
        matchedRule: prot.matchedRule,
      });
    }
  }

  for (const [loPath, loSha] of localTree.entries()) {
    if (upstream.tree.has(loPath)) continue;
    const prot = resolveProtectionStatus(loPath, rules);
    if (prot.protected) {
      protectedFiles += 1;
      files.push({
        path: loPath,
        status: "PROTECTED",
        category: "Custom/Protected",
        localSha: loSha,
        upstreamSha: null,
        protected: true,
        protectionSource: prot.source,
        matchedRule: prot.matchedRule,
      });
    } else {
      localOnlyFiles += 1;
      files.push({
        path: loPath,
        status: "LOCAL_ONLY",
        category: classifyCorePath(loPath, rules),
        localSha: loSha,
        upstreamSha: null,
        protected: false,
        protectionSource: prot.source,
        matchedRule: prot.matchedRule,
      });
    }
  }

  const order: Record<CoreFileStatus, number> = {
    NEW: 0,
    MODIFIED: 1,
    LOCAL_ONLY: 2,
    PROTECTED: 3,
  };
  files.sort((a, b) => order[a.status] - order[b.status] || a.path.localeCompare(b.path));

  return {
    upstreamRepo: UPSTREAM_REPO,
    localVersion,
    upstreamVersion: upstream.version,
    upstreamSha: upstream.sha,
    hasUpdate: upstream.version !== "unknown" && upstream.version !== localVersion,
    checkedAt: upstream.ts,
    release: upstream.release,
    counts: {
      totalCompared: files.length,
      newFiles,
      modifiedFiles,
      protectedFiles,
      localOnlyFiles,
    },
    files,
  };
}

function buildUnifiedDiff(filePath: string, localContent: string | null, upstreamContent: string): { diff: string; additions: number; deletions: number } {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "co-core-diff-"));
  const oldFile = path.join(tmpDir, "old.txt");
  const newFile = path.join(tmpDir, "new.txt");
  try {
    fs.writeFileSync(oldFile, localContent ?? "", "utf8");
    fs.writeFileSync(newFile, upstreamContent, "utf8");
    let rawDiff = "";
    try {
      execFileSync(
        "git",
        ["diff", "--no-index", "-u", "--", oldFile, newFile],
        { encoding: "utf8", maxBuffer: 10 * 1024 * 1024, windowsHide: true },
      );
      return { diff: "", additions: 0, deletions: 0 };
    } catch (err) {
      const e = err as { status?: number; stdout?: string | Buffer };
      if (e.status === 1 && e.stdout) {
        rawDiff = String(e.stdout);
      } else {
        throw err;
      }
    }

    const lines = rawDiff.split("\n");
    const headerLines =
      localContent === null
        ? [`diff --git a/${filePath} b/${filePath}`, "new file mode 100644"]
        : [`diff --git a/${filePath} b/${filePath}`];
    const bodyLines = lines
      .filter((l) => !l.startsWith("diff --git ") && !l.startsWith("index "))
      .map((l) => {
        if (l.startsWith("--- ")) return localContent === null ? "--- /dev/null" : `--- a/${filePath}`;
        if (l.startsWith("+++ ")) return `+++ b/${filePath}`;
        return l;
      });
    let additions = 0;
    let deletions = 0;
    for (const l of bodyLines) {
      if (l.startsWith("+") && !l.startsWith("+++")) additions += 1;
      if (l.startsWith("-") && !l.startsWith("---")) deletions += 1;
    }
    return {
      diff: [...headerLines, ...bodyLines].join("\n").trimEnd() + "\n",
      additions,
      deletions,
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
    }
  }
}

export async function computeFileDiff(rawPath: string, preloadedRules?: CoreUpdateRule[]): Promise<CoreDiffResult> {
  const filePath = normalizeRepoPath(rawPath);
  if (!isSafeRelativeRepoPath(filePath)) {
    throw new Error("Path file tidak valid.");
  }
  const rules = preloadedRules ?? (await loadCoreUpdateRules());
  if (isProtectedCustomPath(filePath, rules)) {
    throw new Error(`File "${filePath}" masuk blacklist custom (Protected).`);
  }

  const res = await fetchWithTimeout(
    `https://raw.githubusercontent.com/${UPSTREAM_REPO}/${UPSTREAM_BRANCH}/${filePath}`,
    "text/plain",
  );
  if (!res.ok) {
    throw new Error(`Gagal mengambil file "${filePath}" dari upstream (HTTP ${res.status}).`);
  }
  const upstreamContent = await res.text();
  const repoRoot = resolveRepoRoot();
  const absLocal = path.resolve(repoRoot, filePath);
  const localContent = fs.existsSync(absLocal) && fs.statSync(absLocal).isFile()
    ? fs.readFileSync(absLocal, "utf8")
    : null;

  const { diff, additions, deletions } = buildUnifiedDiff(filePath, localContent, upstreamContent);
  if (!diff) {
    return { path: filePath, status: "UNCHANGED", additions: 0, deletions: 0, diff: "" };
  }
  return {
    path: filePath,
    status: localContent === null ? "NEW" : "MODIFIED",
    additions,
    deletions,
    diff,
  };
}

export async function recordCoreUpdateHistory(item: CoreUpdateHistoryItem): Promise<void> {
  if (!isMysqlEnabled()) return;
  try {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.query(
      `INSERT INTO co_core_update_history
        (id, local_version, upstream_version, upstream_sha, selected_files_json, stats_json, patch_filename, u3_key, patch_size_bytes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        item.id,
        item.localVersion,
        item.upstreamVersion,
        item.upstreamSha,
        JSON.stringify(item.selectedFiles),
        JSON.stringify(item.stats),
        item.patchFilename,
        item.u3Key,
        item.patchSizeBytes,
        item.createdBy,
        item.createdAt,
      ],
    );
  } catch {
  }
}

export async function loadCoreUpdateHistory(limit = 30): Promise<CoreUpdateHistoryItem[]> {
  if (!isMysqlEnabled()) return [];
  try {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      `SELECT id, local_version, upstream_version, upstream_sha, selected_files_json, stats_json, patch_filename, u3_key, patch_size_bytes, created_by, created_at
       FROM co_core_update_history
       ORDER BY created_at DESC
       LIMIT ?`,
      [limit],
    );
    if (!Array.isArray(rows)) return [];
    return (rows as Record<string, unknown>[]).map((r) => {
      let selectedFiles: string[] = [];
      let stats = { fileCount: 0, additions: 0, deletions: 0, newCount: 0, modifiedCount: 0 };
      try {
        const sf = JSON.parse(String(r.selected_files_json || "[]"));
        if (Array.isArray(sf)) selectedFiles = sf.map(String);
      } catch {
      }
      try {
        const st = JSON.parse(String(r.stats_json || "{}"));
        if (st && typeof st === "object") {
          stats = {
            fileCount: Number(st.fileCount || selectedFiles.length),
            additions: Number(st.additions || 0),
            deletions: Number(st.deletions || 0),
            newCount: Number(st.newCount || 0),
            modifiedCount: Number(st.modifiedCount || 0),
          };
        }
      } catch {
      }
      return {
        id: String(r.id || ""),
        localVersion: String(r.local_version || ""),
        upstreamVersion: String(r.upstream_version || ""),
        upstreamSha: r.upstream_sha ? String(r.upstream_sha) : null,
        selectedFiles,
        stats,
        patchFilename: String(r.patch_filename || ""),
        u3Key: r.u3_key ? String(r.u3_key) : null,
        patchSizeBytes: r.patch_size_bytes !== null && r.patch_size_bytes !== undefined ? Number(r.patch_size_bytes) : null,
        createdBy: r.created_by ? String(r.created_by) : null,
        createdAt: Number(r.created_at || 0),
      };
    });
  } catch {
    return [];
  }
}

export async function buildSelectivePatch(rawPaths: string[], actorUsername: string): Promise<{
  filename: string;
  patchText: string;
  historyItem: CoreUpdateHistoryItem;
}> {
  const uniquePaths = Array.from(new Set(rawPaths.map(normalizeRepoPath).filter(Boolean)));
  if (uniquePaths.length === 0) {
    throw new Error("Pilih minimal 1 file core untuk di-export.");
  }
  if (uniquePaths.length > MAX_PATCH_FILES) {
    throw new Error(`Maksimal ${MAX_PATCH_FILES} file per export patch sinkron.`);
  }
  const rules = await loadCoreUpdateRules();
  for (const p of uniquePaths) {
    if (!isSafeRelativeRepoPath(p)) {
      throw new Error(`Path tidak valid: "${p}".`);
    }
    if (isProtectedCustomPath(p, rules)) {
      throw new Error(`Ditolak: "${p}" termasuk file/folder custom yang diproteksi (blacklist).`);
    }
  }

  const repoRoot = resolveRepoRoot();
  const localVersion = readLocalVersion(repoRoot);
  const snapshot = await fetchUpstreamSnapshot(false);

  const chunks: string[] = [];
  let additions = 0;
  let deletions = 0;
  let newCount = 0;
  let modifiedCount = 0;
  const includedFiles: string[] = [];

  for (const p of uniquePaths) {
    const d = await computeFileDiff(p, rules);
    if (d.status === "UNCHANGED" || !d.diff) continue;
    chunks.push(d.diff);
    includedFiles.push(p);
    additions += d.additions;
    deletions += d.deletions;
    if (d.status === "NEW") newCount += 1;
    else modifiedCount += 1;
  }

  if (chunks.length === 0) {
    throw new Error("Tidak ada perbedaan isi pada file yang dipilih.");
  }

  const safeVer = snapshot.version.replace(/[^a-zA-Z0-9._-]/g, "-");
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `core-update-${localVersion}-to-${safeVer}-${stamp}.patch`;
  const patchText = chunks.join("\n");

  const id = `coreupd-${crypto.randomBytes(6).toString("hex")}`;
  const uploaded = await uploadCorePatchToU3(id, filename, patchText);
  const historyItem: CoreUpdateHistoryItem = {
    id,
    localVersion,
    upstreamVersion: snapshot.version,
    upstreamSha: snapshot.sha || null,
    selectedFiles: includedFiles,
    stats: {
      fileCount: includedFiles.length,
      additions,
      deletions,
      newCount,
      modifiedCount,
    },
    patchFilename: filename,
    u3Key: uploaded?.u3Key ?? null,
    patchSizeBytes: uploaded?.sizeBytes ?? Buffer.byteLength(patchText, "utf8"),
    createdBy: actorUsername,
    createdAt: Date.now(),
  };
  await recordCoreUpdateHistory(historyItem);

  return { filename, patchText, historyItem };
}

export async function getCoreUpdateHistoryById(id: string): Promise<CoreUpdateHistoryItem | null> {
  if (!isMysqlEnabled()) return null;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    `SELECT id, local_version, upstream_version, upstream_sha, selected_files_json, stats_json, patch_filename, u3_key, patch_size_bytes, created_by, created_at
     FROM co_core_update_history
     WHERE id = ?
     LIMIT 1`,
    [id],
  );
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const r = rows[0] as Record<string, unknown>;
  let selectedFiles: string[] = [];
  let stats = { fileCount: 0, additions: 0, deletions: 0, newCount: 0, modifiedCount: 0 };
  try {
    const sf = JSON.parse(String(r.selected_files_json || "[]"));
    if (Array.isArray(sf)) selectedFiles = sf.map(String);
  } catch {
  }
  try {
    const st = JSON.parse(String(r.stats_json || "{}"));
    if (st && typeof st === "object") {
      stats = {
        fileCount: Number(st.fileCount || selectedFiles.length),
        additions: Number(st.additions || 0),
        deletions: Number(st.deletions || 0),
        newCount: Number(st.newCount || 0),
        modifiedCount: Number(st.modifiedCount || 0),
      };
    }
  } catch {
  }
  return {
    id: String(r.id || ""),
    localVersion: String(r.local_version || ""),
    upstreamVersion: String(r.upstream_version || ""),
    upstreamSha: r.upstream_sha ? String(r.upstream_sha) : null,
    selectedFiles,
    stats,
    patchFilename: String(r.patch_filename || ""),
    u3Key: r.u3_key ? String(r.u3_key) : null,
    patchSizeBytes: r.patch_size_bytes !== null && r.patch_size_bytes !== undefined ? Number(r.patch_size_bytes) : null,
    createdBy: r.created_by ? String(r.created_by) : null,
    createdAt: Number(r.created_at || 0),
  };
}

export async function clearCoreUpdateHistoryU3File(id: string): Promise<{ found: boolean; u3Deleted: boolean }> {
  const entry = await getCoreUpdateHistoryById(id);
  if (!entry) return { found: false, u3Deleted: false };
  let u3Deleted = false;
  if (entry.u3Key) {
    u3Deleted = await deleteCorePatchFromU3(entry.u3Key);
  }
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.query("UPDATE co_core_update_history SET u3_key = NULL, patch_size_bytes = NULL WHERE id = ?", [id]);
  }
  return { found: true, u3Deleted };
}

export async function deleteCoreUpdateHistoryEntry(id: string): Promise<{ found: boolean; u3Deleted: boolean }> {
  const entry = await getCoreUpdateHistoryById(id);
  if (!entry) return { found: false, u3Deleted: false };
  let u3Deleted = false;
  if (entry.u3Key) {
    u3Deleted = await deleteCorePatchFromU3(entry.u3Key);
  }
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.query("DELETE FROM co_core_update_history WHERE id = ?", [id]);
  }
  return { found: true, u3Deleted };
}
