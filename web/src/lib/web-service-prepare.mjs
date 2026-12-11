

import crypto from "node:crypto";
import path from "node:path";

export const FAILURE_BACKOFF_MS = 5 * 60 * 1000;

const INSTALL_STAMP = path.join("node_modules", ".career-ops-service-install");
const BUILD_STAMP = ".career-ops-service-build";

export class PrepareError extends Error {
  constructor(step, status) {
    super(`${step} failed (exit ${status ?? "unknown"})`);
    this.name = "PrepareError";
    this.step = step;
    this.status = status;
  }
}

function digest(...parts) {
  const hash = crypto.createHash("sha256");
  for (const part of parts) {
    hash.update(String(part));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function npmInvocation({ platform, execPath, exists }) {
  if (platform !== "win32") return { command: "npm", prefix: [], shell: false };
  const cli = path.win32.join(path.win32.dirname(execPath), "node_modules", "npm", "bin", "npm-cli.js");
  if (exists(cli)) return { command: execPath, prefix: [cli], shell: false };
  return { command: "npm.cmd", prefix: [], shell: true };
}

export function sourceFingerprint({ git, walk, untracked = () => "" }) {
  const head = git(["rev-parse", "HEAD"]);
  if (head === null) return digest("files", walk());

  return digest("git", head.trim(), git(["status", "--porcelain"]) ?? "", git(["diff", "HEAD"]) ?? "", untracked());
}

export function walkSignature({ fs, walkTree, repoRoot }) {
  const skip = (entry) => entry.isDirectory() && (entry.name === "node_modules" || entry.name.startsWith(".next"));
  const files = [];
  for (const dir of ["web", "lib"]) {
    const abs = path.join(repoRoot, dir);
    if (fs.existsSync(abs)) files.push(...walkTree(abs, { skip }));
  }
  for (const entry of fs.readdirSync(repoRoot, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".mjs")) files.push(path.join(repoRoot, entry.name));
  }
  return files
    .map((file) => {
      const stat = fs.statSync(file);
      return `${path.relative(repoRoot, file).split(path.sep).join("/")}:${stat.size}:${Math.trunc(stat.mtimeMs)}`;
    })
    .sort()
    .join("\n");
}

export function untrackedSignature({ fs, git, repoRoot }) {
  const listed = git(["ls-files", "--others", "--exclude-standard", "-z"]);
  if (!listed) return "";
  return listed
    .split("\0")
    .filter(Boolean)
    .sort()
    .map((rel) => {
      try {
        const stat = fs.statSync(path.join(repoRoot, rel));
        return `${rel}:${stat.size}:${Math.trunc(stat.mtimeMs)}`;
      } catch {
        return `${rel}:gone`;
      }
    })
    .join("\n");
}

function readStamp(fs, file) {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return null;
  }
}

function writeStamp(fs, file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${value}\n`);
}

export function prepareService({ webDir, runtime, env, fs, fingerprint, runNpm, log }) {
  const lockfile = fs.readFileSync(path.join(webDir, "package-lock.json"), "utf8");
  const installKey = digest("install", lockfile, runtime);
  const buildKey = digest("build", installKey, fingerprint());
  const distDir = path.resolve(webDir, env.BUILD_DIST || ".next");
  const installStamp = path.join(webDir, INSTALL_STAMP);
  const buildStamp = path.join(distDir, BUILD_STAMP);

  const step = (name, args) => {
    const status = runNpm(args);
    if (status !== 0) throw new PrepareError(name, status);
  };

  let installed = false;
  if (readStamp(fs, installStamp) !== installKey || !fs.existsSync(path.join(webDir, "node_modules"))) {
    log("Installing dependencies (npm ci)...");
    step("npm ci", ["ci"]);
    writeStamp(fs, installStamp, installKey);
    installed = true;
  }

  let built = false;
  if (installed || readStamp(fs, buildStamp) !== buildKey || !fs.existsSync(path.join(distDir, "BUILD_ID"))) {
    log("Building (npm run build)...");
    step("npm run build", ["run", "build"]);
    writeStamp(fs, buildStamp, buildKey);
    built = true;
  }

  if (!installed && !built) log("Dependencies and build are up to date.");
  return { installed, built };
}
