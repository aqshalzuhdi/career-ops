import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const VALID_NODE_CRON_FILES = [
  "server-control-agent",
  "mysql-queue-worker",
  "scheduled-jobs-runner",
  "co-run",
  "co-watchdog",
  "co-u3-sync",
  "co-sync",
  "co-failover",
] as const;

export type NodeCronFile = (typeof VALID_NODE_CRON_FILES)[number];

export interface SshTargetInput {
  host: string;
  port?: number;
  user: string;
  authType?: "key" | "password";
  secret?: string;
}

export interface SshProbeResult {
  ok: boolean;
  latencyMs: number;
  detail: string;
  whoami?: string;
  crontab?: string;
}

export interface CronProvisionResult {
  ok: boolean;
  mode: "local" | "ssh";
  user: string;
  backupPath?: string;
  blockApplied: string;
  crontab: string;
  detail: string;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const VALID_USER_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const VALID_HOST_RE = /^[a-zA-Z0-9._:\[\]-]{1,255}$/;
const VALID_CRON_SET = new Set<string>(VALID_NODE_CRON_FILES);

export function sanitizeCronFiles(input: unknown): NodeCronFile[] {
  if (!Array.isArray(input)) return ["server-control-agent"];
  const unique = new Set<NodeCronFile>();
  for (const item of input) {
    if (typeof item === "string" && VALID_CRON_SET.has(item)) {
      unique.add(item as NodeCronFile);
    }
  }
  return Array.from(unique);
}

export function validateNodeId(nodeId: string): string {
  const clean = String(nodeId || "").trim();
  if (!VALID_ID_RE.test(clean)) {
    throw new Error("Invalid nodeId format (allowed: letters, numbers, _, -).");
  }
  return clean;
}

export function validateSshTarget(target: SshTargetInput): {
  host: string;
  port: number;
  user: string;
  authType: "key" | "password";
  secret: string;
} {
  const host = String(target.host || "").trim();
  const user = String(target.user || "").trim();
  const port = Math.min(65535, Math.max(1, Math.round(Number(target.port || 22))));
  const authType = target.authType === "password" ? "password" : "key";
  const secret = String(target.secret || "").trim();

  if (!host || host.startsWith("-") || !VALID_HOST_RE.test(host)) {
    throw new Error("Invalid SSH host.");
  }
  if (!user || user.startsWith("-") || !VALID_USER_RE.test(user)) {
    throw new Error("Invalid SSH user.");
  }
  return { host, port, user, authType, secret };
}

export function getCronMarkerBounds(nodeId: string): { begin: string; end: string } {
  const safeId = validateNodeId(nodeId);
  return {
    begin: `# BEGIN career-ops:${safeId}`,
    end: `# END career-ops:${safeId}`,
  };
}

export function buildManagedCronBlock(
  nodeId: string,
  cronFiles: NodeCronFile[],
  token?: string,
  repoRoot = "/opt/career-ops",
): string {
  const safeId = validateNodeId(nodeId);
  const { begin, end } = getCronMarkerBounds(safeId);
  const cleanToken = String(token || "").replace(/["'\\\r\n]/g, "");
  const cleanRoot = repoRoot.replace(/[^a-zA-Z0-9/_.-]/g, "") || "/opt/career-ops";
  const lines: string[] = [begin];

  for (const file of sanitizeCronFiles(cronFiles)) {
    if (file === "co-run") {
      lines.push(`@reboot nohup ${cleanRoot}/scripts/deploy/co-run.sh >/dev/null 2>&1 &`);
    } else if (file === "co-watchdog") {
      lines.push(`* * * * * flock -n /tmp/co-watchdog.lock ${cleanRoot}/scripts/deploy/co-watchdog.sh >> /tmp/co-watchdog.log 2>&1`);
    } else if (file === "co-u3-sync") {
      lines.push(`*/2 * * * * flock -n /tmp/co-u3-sync.lock ${cleanRoot}/scripts/deploy/co-u3-sync.sh >> /tmp/co-u3-sync.log 2>&1`);
    } else if (file === "server-control-agent") {
      const tokenEnv = cleanToken ? ` CAREER_OPS_NODE_TOKEN="${cleanToken}"` : "";
      lines.push(
        `* * * * * flock -n /tmp/co-agent.lock CAREER_OPS_NODE_ID="${safeId}"${tokenEnv} /usr/bin/node ${cleanRoot}/web/scripts/server-control-agent.mjs --once >> /tmp/co-agent.log 2>&1`,
      );
    } else if (file === "mysql-queue-worker") {
      lines.push(
        `* * * * * [ ! -f /tmp/co-sync.building ] && flock -n /tmp/co-worker.lock /usr/bin/node ${cleanRoot}/scripts/mysql-queue-worker.mjs --once >> /tmp/co-worker.log 2>&1`,
      );
    } else if (file === "scheduled-jobs-runner") {
      lines.push(
        `* * * * * [ ! -f /tmp/co-sync.building ] && flock -n /tmp/co-scheduler.lock /usr/bin/node ${cleanRoot}/web/scripts/scheduled-jobs-runner.mjs --once >> /tmp/co-scheduler.log 2>&1`,
      );
    } else if (file === "co-sync") {
      lines.push(`*/2 * * * * flock -n /tmp/co-sync.lock ${cleanRoot}/scripts/deploy/co-sync.sh >> /tmp/co-sync.log 2>&1`);
    } else if (file === "co-failover") {
      lines.push(`* * * * * flock -n /tmp/co-failover.lock ${cleanRoot}/scripts/deploy/co-failover.sh >> /tmp/co-failover.log 2>&1`);
    }
  }

  lines.push(end);
  return lines.join("\n");
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function mergeManagedCronBlock(existingCrontab: string, nodeId: string, block: string): string {
  const safeId = validateNodeId(nodeId);
  const { begin, end } = getCronMarkerBounds(safeId);
  const beginEsc = escapeRegExp(begin);
  const endEsc = escapeRegExp(end);
  const blockRe = new RegExp(`${beginEsc}[\\s\\S]*?${endEsc}\\n?`, "g");

  let cleaned = String(existingCrontab || "").replace(blockRe, "");
  // Deduplicate legacy unmarked daemon lines so unified marker block is the single source of truth.
  const managedPatterns = [
    "co-run.sh",
    "co-sync.sh",
    "co-failover.sh",
    "co-watchdog.sh",
    "co-u3-sync.sh",
    "mysql-queue-worker.mjs",
    "scheduled-jobs-runner.mjs",
    "server-control-agent.mjs",
  ];
  const keptLines = cleaned
    .split(/\r?\n/)
    .filter((line) => !managedPatterns.some((pat) => line.includes(pat)));

  while (keptLines.length > 0 && keptLines[keptLines.length - 1].trim() === "") {
    keptLines.pop();
  }
  const hasActiveEntries = block
    .split("\n")
    .some((line) => line.trim() && !line.startsWith("#"));
  if (hasActiveEntries) {
    keptLines.push(block);
  }
  return keptLines.length > 0 ? `${keptLines.join("\n")}\n` : "";
}

async function withTempKeyFile<T>(secret: string, fn: (keyPath: string | null) => Promise<T>): Promise<T> {
  if (!secret) return fn(null);
  const keyPath = path.join(os.tmpdir(), `co-ssh-key-${process.pid}-${Date.now()}.pem`);
  fs.writeFileSync(keyPath, `${secret.trim()}\n`, { mode: 0o600 });
  try {
    return await fn(keyPath);
  } finally {
    try {
      fs.unlinkSync(keyPath);
    } catch {
    }
  }
}

function writeCrontabStdin(content: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("crontab", ["-"], { stdio: ["pipe", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `crontab exited with code ${code}`));
    });
    child.stdin.write(content, "utf8");
    child.stdin.end();
  });
}


export async function runSshRemote(
  validated: { host: string; port: number; user: string; authType: "key" | "password"; secret: string },
  remoteCmd: string,
  timeoutMs = 15000,
): Promise<{ stdout: string }> {
  const baseArgs = [
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "ConnectTimeout=8",
    "-p",
    String(validated.port),
  ];
  const dest = `${validated.user}@${validated.host}`;
  if (validated.authType === "password") {
    if (!validated.secret) {
      throw new Error("SSH password is empty. Fill SSH Password in Nodes & Network and click Save Config.");
    }
    try {
      const { stdout } = await execFileAsync(
        "sshpass",
        ["-e", "ssh", "-o", "PubkeyAuthentication=no", ...baseArgs, dest, remoteCmd],
        {
          timeout: timeoutMs,
          env: { ...process.env, SSHPASS: validated.secret },
        },
      );
      return { stdout };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("ENOENT")) {
        throw new Error("sshpass is not installed on this VPS host. Switch SSH Auth to Key (PEM) or install sshpass.");
      }
      throw err;
    }
  }
  return withTempKeyFile(validated.secret, async (keyPath) => {
    const args = ["-o", "BatchMode=yes", ...baseArgs];
    if (keyPath) args.push("-i", keyPath);
    args.push(dest, remoteCmd);
    try {
      const { stdout } = await execFileAsync("ssh", args, { timeout: timeoutMs });
      return { stdout };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!keyPath && /Permission denied/i.test(msg)) {
        throw new Error(
          `SSH Permission denied for ${dest}:${validated.port} (no private key provided). Paste your SSH Private Key (PEM) or switch to Password auth in Nodes & Network.`,
        );
      }
      throw err;
    }
  });
}

export async function testSshConnection(target: SshTargetInput): Promise<SshProbeResult> {
  const started = Date.now();
  try {
    const validated = validateSshTarget(target);
    const { stdout } = await runSshRemote(
      validated,
      "whoami && echo __CO_CRON__ && (crontab -l 2>/dev/null || true)",
      12000,
    );
    const parts = stdout.split("__CO_CRON__");
    const whoami = (parts[0] || "").trim();
    const crontab = (parts[1] || "").trim();
    return {
      ok: true,
      latencyMs: Date.now() - started,
      detail: `SSH connected as ${whoami || validated.user} on ${validated.host}:${validated.port} (${validated.authType})`,
      whoami: whoami || validated.user,
      crontab,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      detail: err instanceof Error ? err.message : "SSH connection test failed.",
    };
  }
}

export async function installLocalCrontabBlock(
  nodeId: string,
  cronFiles: NodeCronFile[],
  token?: string,
  repoRoot = "/opt/career-ops",
): Promise<CronProvisionResult> {
  const safeId = validateNodeId(nodeId);
  const blockApplied = buildManagedCronBlock(safeId, cronFiles, token, repoRoot);
  let whoami = "unknown";
  let existing = "";

  try {
    const res = await execFileAsync("whoami", [], { timeout: 3000 });
    whoami = res.stdout.trim() || "unknown";
  } catch {
  }
  try {
    const res = await execFileAsync("crontab", ["-l"], { timeout: 5000 });
    existing = res.stdout || "";
  } catch {
    existing = "";
  }

  const backupPath = path.join(os.tmpdir(), `co-crontab-backup-${safeId}-${Date.now()}.txt`);
  try {
    fs.writeFileSync(backupPath, existing, { mode: 0o600 });
  } catch {
  }

  const nextCrontab = mergeManagedCronBlock(existing, safeId, blockApplied);
  await writeCrontabStdin(nextCrontab);

  let verifyCrontab = nextCrontab;
  try {
    const res = await execFileAsync("crontab", ["-l"], { timeout: 5000 });
    verifyCrontab = res.stdout || "";
  } catch {
  }

  return {
    ok: true,
    mode: "local",
    user: whoami,
    backupPath,
    blockApplied,
    crontab: verifyCrontab.trim(),
    detail: `Crontab updated idempotently for user "${whoami}" (backup: ${backupPath}).`,
  };
}

export async function provisionNodeCrontab(opts: {
  nodeId: string;
  cronFiles: NodeCronFile[];
  token?: string;
  ssh?: SshTargetInput;
  repoRoot?: string;
}): Promise<CronProvisionResult> {
  const safeId = validateNodeId(opts.nodeId);
  if (!opts.ssh || !opts.ssh.host) {
    return installLocalCrontabBlock(safeId, opts.cronFiles, opts.token, opts.repoRoot);
  }
  const validated = validateSshTarget(opts.ssh);
  const blockApplied = buildManagedCronBlock(safeId, opts.cronFiles, opts.token, opts.repoRoot);
  const readRes = await runSshRemote(
    validated,
    "whoami && echo __CO_CRON__ && (crontab -l 2>/dev/null || true)",
    12000,
  );
  const parts = readRes.stdout.split("__CO_CRON__");
  const whoami = (parts[0] || validated.user).trim();
  const existing = parts[1] || "";
  const merged = mergeManagedCronBlock(existing, safeId, blockApplied);
  const encoded = Buffer.from(merged, "utf8").toString("base64");
  const applyCmd = `echo ${encoded} | base64 -d | crontab - && crontab -l 2>/dev/null || true`;
  const applyRes = await runSshRemote(validated, applyCmd, 15000);
  return {
    ok: true,
    mode: "ssh",
    user: whoami,
    blockApplied,
    crontab: (applyRes.stdout || "").trim(),
    detail: `Remote crontab updated idempotently as "${whoami}" on ${validated.host}:${validated.port}.`,
  };
}

export interface LiveServiceProbeItem {
  name: string;
  label: string;
  running: boolean;
  count: number;
}

export interface NodeLiveServicesProbeResult {
  ok: boolean;
  mode: "local" | "ssh";
  host: string;
  checkedAt: string;
  services: LiveServiceProbeItem[];
  cronLines: string[];
  detail: string;
}

const LIVE_SERVICE_PROBES: ReadonlyArray<{ name: string; label: string; pattern: string }> = [
  { name: "co-run.sh", label: "co-run", pattern: "co-run.sh" },
  { name: "ui-server.mjs", label: "ui-server", pattern: "ui-server.mjs" },
  { name: "next-server", label: "next-server", pattern: "next-server" },
  { name: "cloudflared", label: "cloudflared", pattern: "cloudflared" },
  { name: "server-control-agent.mjs", label: "agent", pattern: "server-control-agent.mjs" },
  { name: "scheduled-jobs-runner.mjs", label: "scheduler", pattern: "scheduled-jobs-runner.mjs" },
  { name: "mysql-queue-worker.mjs", label: "mysql-worker", pattern: "mysql-queue-worker.mjs" },
  { name: "co-sync.sh", label: "co-sync", pattern: "co-sync.sh" },
  { name: "cf-watchdog.sh", label: "cf-watchdog", pattern: "cf-watchdog.sh" },
];

export function buildLiveServiceProbeCommand(): string {
  const checks = LIVE_SERVICE_PROBES.map(
    (svc) => `echo "${svc.name}=$(pgrep -fc '${svc.pattern}' 2>/dev/null || echo 0)"`,
  );
  return `${checks.join("; ")}; echo __CO_CRON__; (crontab -l 2>/dev/null || true)`;
}

export function parseLiveServiceProbeOutput(
  stdout: string,
  mode: "local" | "ssh",
  host: string,
): NodeLiveServicesProbeResult {
  const [svcPart = "", cronPart = ""] = String(stdout || "").split("__CO_CRON__");
  const countMap = new Map<string, number>();
  for (const line of svcPart.split(/\r?\n/)) {
    const idx = line.indexOf("=");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = Number.parseInt(line.slice(idx + 1).trim(), 10);
    countMap.set(key, Number.isFinite(val) && val > 0 ? val : 0);
  }
  const services: LiveServiceProbeItem[] = LIVE_SERVICE_PROBES.map((svc) => {
    const count = countMap.get(svc.name) ?? 0;
    return {
      name: svc.name,
      label: svc.label,
      running: count > 0,
      count,
    };
  });
  const cronLines = cronPart
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => Boolean(line) && !line.startsWith("#"));
  const upCount = services.filter((s) => s.running).length;
  return {
    ok: true,
    mode,
    host,
    checkedAt: new Date().toISOString(),
    services,
    cronLines,
    detail: `Probed ${services.length} services (${upCount} running) and ${cronLines.length} active cron entries via ${mode}.`,
  };
}

export async function probeNodeLiveServicesViaSsh(opts: {
  nodeId: string;
  ssh?: SshTargetInput;
}): Promise<NodeLiveServicesProbeResult> {
  validateNodeId(opts.nodeId);
  const cmd = buildLiveServiceProbeCommand();
  if (!opts.ssh || !opts.ssh.host) {
    try {
      const { stdout } = await execFileAsync("sh", ["-c", cmd], { timeout: 10000 });
      return parseLiveServiceProbeOutput(stdout, "local", "localhost");
    } catch (err) {
      return {
        ok: false,
        mode: "local",
        host: "localhost",
        checkedAt: new Date().toISOString(),
        services: [],
        cronLines: [],
        detail: err instanceof Error ? err.message : "Local live service probe failed.",
      };
    }
  }
  const validated = validateSshTarget(opts.ssh);
  try {
    const { stdout } = await runSshRemote(validated, cmd, 15000);
    return parseLiveServiceProbeOutput(stdout, "ssh", validated.host);
  } catch (err) {
    return {
      ok: false,
      mode: "ssh",
      host: validated.host,
      checkedAt: new Date().toISOString(),
      services: [],
      cronLines: [],
      detail: err instanceof Error ? err.message : "Remote SSH live service probe failed.",
    };
  }
}


export function buildGitCloneCommand(repoUrl: string, branch = "main", pat?: string, repoRoot = "/opt/career-ops"): string {
  const cleanUrl = String(repoUrl || "").trim();
  if (!/^https:\/\/[a-zA-Z0-9._-]+\/[a-zA-Z0-9._/-]+(?:\.git)?$/.test(cleanUrl)) {
    throw new Error("Invalid HTTPS GitHub repository URL.");
  }
  const cleanBranch = String(branch || "main").trim().replace(/[^a-zA-Z0-9._/-]/g, "") || "main";
  const cleanRoot = repoRoot.replace(/[^a-zA-Z0-9/_.-]/g, "") || "/opt/career-ops";
  const cleanPat = String(pat || "").replace(/[^a-zA-Z0-9_-]/g, "");
  const askpassSetup = cleanPat
    ? `ASKPASS=$(mktemp /tmp/co-askpass.XXXXXX); chmod 700 "$ASKPASS"; printf '#!/bin/sh\ncase "$1" in *Username*) echo "x-access-token";; *) echo "%s";; esac\n' '${cleanPat}' > "$ASKPASS"; trap 'rm -f "$ASKPASS"' EXIT; export GIT_ASKPASS="$ASKPASS" GIT_TERMINAL_PROMPT=0; `
    : "";
  return `${askpassSetup}if [ -d "${cleanRoot}/.git" ]; then git -C "${cleanRoot}" fetch origin "${cleanBranch}" && git -C "${cleanRoot}" checkout "${cleanBranch}" && git -C "${cleanRoot}" pull origin "${cleanBranch}"; else git clone --branch "${cleanBranch}" "${cleanUrl}" "${cleanRoot}"; fi && git -C "${cleanRoot}" remote set-url origin "${cleanUrl}"`;
}

const REMOTE_LOG_PATHS: Record<string, string> = {
  co: "/tmp/co.log",
  cloudflared: "/var/log/cloudflared.log",
  co_sync: "/tmp/co-sync.log",
  agent: "/opt/career-ops/.career-ops-web/server-control-agent.log",
  worker: "/tmp/co-worker.log",
  scheduler: "/tmp/co-scheduler.log",
  watchdog: "/tmp/co-watchdog.log",
  failover: "/tmp/co-failover.log",
};

export function buildRemoteLogTailCommand(logKey: string, lines = 120): string {
  const target = REMOTE_LOG_PATHS[logKey] || REMOTE_LOG_PATHS.co;
  const clamped = Math.min(400, Math.max(10, Math.round(Number(lines) || 120)));
  return `if [ -f "${target}" ]; then tail -n ${clamped} "${target}"; else echo "[missing] ${target}"; fi`;
}

export function buildZeroDowntimeDeployCommand(branch = "main", runNpmCi = false, repoRoot = "/opt/career-ops"): string {
  const cleanBranch = String(branch || "main").trim().replace(/[^a-zA-Z0-9._/-]/g, "") || "main";
  const cleanRoot = repoRoot.replace(/[^a-zA-Z0-9/_.-]/g, "") || "/opt/career-ops";
  const steps = [
    `set -euo pipefail`,
    `touch /tmp/co-sync.building`,
    `PREV_COMMIT="$(git -C "${cleanRoot}" rev-parse HEAD)"`,
    `cleanup() { rm -f /tmp/co-sync.building; }`,
    `trap cleanup EXIT`,
    `git -C "${cleanRoot}" fetch origin "${cleanBranch}"`,
    `git -C "${cleanRoot}" checkout "${cleanBranch}"`,
    `git -C "${cleanRoot}" pull origin "${cleanBranch}"`,
    `cd "${cleanRoot}/web"`,
  ];
  if (runNpmCi) steps.push(`npm ci --omit=dev`);
  steps.push(
    `(pkill -9 -f "[u]i-server.mjs" || true)`,
    `(pkill -9 -f "next/dist/bin/next" || true)`,
    `rm -rf .next`,
    `if ! NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack; then git -C "${cleanRoot}" checkout "$PREV_COMMIT" && NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack; fi`,
    `nohup "${cleanRoot}/scripts/deploy/co-run.sh" >/dev/null 2>&1 &`,
    `OK=0; for i in 1 2 3 4 5 6; do sleep 2; if curl -fsS http://127.0.0.1:3090/api/health >/dev/null 2>&1; then OK=1; break; fi; done`,
    `test "$OK" -eq 1 || echo "[warn] healthcheck timeout on :3090"`,
    `git -C "${cleanRoot}" rev-parse --short HEAD`,
  );
  return steps.join("; ");
}

export function buildRollbackCommand(commitSha: string, repoRoot = "/opt/career-ops"): string {
  const cleanSha = String(commitSha || "").trim();
  if (!/^[0-9a-f]{7,40}$/i.test(cleanSha)) {
    throw new Error("Invalid commit SHA for rollback.");
  }
  const cleanRoot = repoRoot.replace(/[^a-zA-Z0-9/_.-]/g, "") || "/opt/career-ops";
  return [
    `set -euo pipefail`,
    `touch /tmp/co-sync.building`,
    `cleanup() { rm -f /tmp/co-sync.building; }`,
    `trap cleanup EXIT`,
    `git -C "${cleanRoot}" checkout "${cleanSha}"`,
    `cd "${cleanRoot}/web"`,
    `(pkill -9 -f "[u]i-server.mjs" || true)`,
    `(pkill -9 -f "next/dist/bin/next" || true)`,
    `rm -rf .next`,
    `NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack`,
    `nohup "${cleanRoot}/scripts/deploy/co-run.sh" >/dev/null 2>&1 &`,
    `OK=0; for i in 1 2 3 4 5 6; do sleep 2; if curl -fsS http://127.0.0.1:3090/api/health >/dev/null 2>&1; then OK=1; break; fi; done`,
    `test "$OK" -eq 1 || echo "[warn] healthcheck timeout on :3090"`,
    `git -C "${cleanRoot}" rev-parse --short HEAD`,
  ].join("; ");
}

const SYNCABLE_ENV_MAP: Record<string, string> = {
  ".env.local": "web/.env.local",
  ".env.mysql": ".env.mysql",
  ".env.agent": ".env.agent",
  ".env.u3": ".env.u3",
  ".env.cf-failover": ".env.cf-failover",
};

export function buildEnvSyncCommand(fileKey: string, base64Payload: string, repoRoot = "/opt/career-ops"): string {
  const rel = SYNCABLE_ENV_MAP[fileKey];
  if (!rel) throw new Error(`Unsupported env file for remote sync: ${fileKey}`);
  const cleanRoot = repoRoot.replace(/[^a-zA-Z0-9/_.-]/g, "") || "/opt/career-ops";
  const cleanB64 = String(base64Payload || "").replace(/[^A-Za-z0-9+/=]/g, "");
  const target = `${cleanRoot}/${rel}`;
  return `mkdir -p "$(dirname "${target}")"; if [ -f "${target}" ]; then cp "${target}" "${target}.bak.$(date +%s)"; chmod 600 "${target}.bak."*; fi; printf '%s' '${cleanB64}' | base64 -d > "${target}.tmp" && chmod 600 "${target}.tmp" && mv "${target}.tmp" "${target}" && echo "synced:${rel}"`;
}

export function buildPrerequisitesInstallCommand(includeCloudflared = true): string {
  const parts = [
    `export DEBIAN_FRONTEND=noninteractive`,
    `NEED_APT=0`,
    `for cmd in git curl gpg flock crontab ssh sshpass; do command -v "$cmd" >/dev/null 2>&1 || NEED_APT=1; done`,
    `if [ "$NEED_APT" -eq 1 ]; then apt-get update -qq && apt-get install -y -qq git curl ca-certificates gnupg cron util-linux openssh-client sshpass; fi`,
    `if ! command -v node >/dev/null 2>&1; then curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y -qq nodejs; fi`,
  ];
  if (includeCloudflared) {
    parts.push(
      `if ! command -v cloudflared >/dev/null 2>&1; then ARCH="$(dpkg --print-architecture 2>/dev/null || echo amd64)"; curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-\${ARCH}.deb" -o /tmp/cloudflared.deb && dpkg -i /tmp/cloudflared.deb && rm -f /tmp/cloudflared.deb; fi`,
    );
  }
  parts.push(`echo "node=$(node -v 2>/dev/null || echo missing) git=$(git --version 2>/dev/null || echo missing) cf=$(command -v cloudflared >/dev/null 2>&1 && echo ok || echo missing)"`);
  return parts.join("; ");
}

export function buildBootstrapEnvCommand(
  sharedFiles: Array<{ fileKey: string; base64Payload: string }>,
  nodeId: string,
  agentToken?: string,
  repoRoot = "/opt/career-ops",
): string {
  const safeId = validateNodeId(nodeId);
  const cleanRoot = repoRoot.replace(/[^a-zA-Z0-9/_.-]/g, "") || "/opt/career-ops";
  const cmds: string[] = [];
  for (const item of sharedFiles) {
    // Never copy VPS 1's .env.agent blindly; always generate node-specific .env.agent below.
    if (item.fileKey === ".env.agent") continue;
    cmds.push(buildEnvSyncCommand(item.fileKey, item.base64Payload, cleanRoot));
  }
  const cleanToken = String(agentToken || "").replace(/["'\\\r\n]/g, "");
  const agentLines = [`CAREER_OPS_NODE_ID=${safeId}`];
  if (cleanToken) agentLines.push(`CAREER_OPS_NODE_TOKEN=${cleanToken}`);
  const agentB64 = Buffer.from(`${agentLines.join("\n")}\n`, "utf8").toString("base64");
  const agentTarget = `${cleanRoot}/.env.agent`;
  cmds.push(
    `mkdir -p "$(dirname "${agentTarget}")"; printf '%s' '${agentB64}' | base64 -d > "${agentTarget}.tmp" && chmod 600 "${agentTarget}.tmp" && mv "${agentTarget}.tmp" "${agentTarget}" && echo "synced:.env.agent(${safeId})"`,
  );
  return cmds.join("; ");
}

export function buildTunnelStartCommand(cfTunnelToken: string): string {
  const cleanToken = String(cfTunnelToken || "").trim().replace(/[^a-zA-Z0-9._=-]/g, "");
  if (!cleanToken) throw new Error("Cloudflare tunnel token is empty or invalid.");
  const cfCmd = `cloudflared tunnel --no-autoupdate run --token ${cleanToken}`;
  const b64 = Buffer.from(`${cfCmd}\n`, "utf8").toString("base64");
  return [
    `printf '%s' '${b64}' | base64 -d > /tmp/co-cf.cmd`,
    `chmod 600 /tmp/co-cf.cmd`,
    `(pkill -f "cloudflared tunnel" >/dev/null 2>&1 || true)`,
    `nohup ${cfCmd} >/tmp/co-cf.log 2>&1 &`,
    `sleep 2`,
    `echo "tunnel_started"`,
  ].join("; ");
}

export function buildBootstrapBuildAndStartCommand(repoRoot = "/opt/career-ops"): string {
  const cleanRoot = repoRoot.replace(/[^a-zA-Z0-9/_.-]/g, "") || "/opt/career-ops";
  return [
    `set -euo pipefail`,
    `touch /tmp/co-sync.building`,
    `cleanup() { rm -f /tmp/co-sync.building; }`,
    `trap cleanup EXIT`,
    `cd "${cleanRoot}/web"`,
    `npm ci`,
    `(pkill -9 -f "[u]i-server.mjs" || true)`,
    `(pkill -9 -f "next/dist/bin/next" || true)`,
    `rm -rf .next`,
    `NODE_OPTIONS="--max-old-space-size=1024" npx next build --webpack`,
    `(service cron start 2>/dev/null || cron || true)`,
    `chmod +x "${cleanRoot}/scripts/deploy/"*.sh 2>/dev/null || true`,
    `nohup "${cleanRoot}/scripts/deploy/co-run.sh" >/tmp/co-run.log 2>&1 &`,
    `OK=0; for i in 1 2 3 4 5 6 7 8 9 10; do sleep 2; if curl -fsS http://127.0.0.1:3090/api/health >/dev/null 2>&1; then OK=1; break; fi; done`,
    `echo "health_ok=$OK"`,
  ].join("; ");
}
