import fs from "node:fs";
import path from "node:path";

export type AllowedLogKey = "co" | "cloudflared" | "co_sync" | "agent" | "worker" | "scheduler" | "watchdog" | "failover";

function resolveAgentLogPath(): string {
  const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
  return path.join(dataRoot, ".career-ops-web", "server-control-agent.log");
}

function getLogPath(key: AllowedLogKey): string {
  if (key === "cloudflared") return "/var/log/cloudflared.log";
  if (key === "co_sync") return "/tmp/co-sync.log";
  if (key === "agent") return resolveAgentLogPath();
  if (key === "worker") return "/tmp/co-worker.log";
  if (key === "scheduler") return "/tmp/co-scheduler.log";
  if (key === "watchdog") return "/tmp/co-watchdog.log";
  if (key === "failover") return "/tmp/co-failover.log";
  return "/tmp/co.log";
}

const REDACT_PATTERNS: Array<[RegExp, string]> = [
  [/(--token\s+)[^\s"']+/gi, "$1[REDACTED]"],
  [/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[REDACTED]"],
  [/(mysql:\/\/[^:\s/]+:)[^@\s]+(@)/gi, "$1[REDACTED]$2"],
  [/(postgres(?:ql)?:\/\/[^:\s/]+:)[^@\s]+(@)/gi, "$1[REDACTED]$2"],
  [/(redis:\/\/[^:\s/]*:)[^@\s]+(@)/gi, "$1[REDACTED]$2"],
  [/((?:password|secret|token|api[_-]?key)\s*[:=]\s*["']?)[^\s"',}]+/gi, "$1[REDACTED]"],
];

export function redactLogLine(line: string): string {
  let out = String(line || "");
  for (const [pattern, replacement] of REDACT_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function readSafeLogTail(
  key: AllowedLogKey,
  maxLines = 120,
): { key: AllowedLogKey; path: string; exists: boolean; lines: string[]; sizeBytes: number } {
  const filePath = getLogPath(key);
  const clamped = Math.min(400, Math.max(10, Number(maxLines || 120)));
  if (!filePath || !fs.existsSync(filePath)) {
    return { key, path: filePath, exists: false, lines: [], sizeBytes: 0 };
  }
  const stat = fs.statSync(filePath);
  const maxBytes = 128 * 1024;
  const start = Math.max(0, stat.size - maxBytes);
  const length = stat.size - start;
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, start);
    const rawLines = buf.toString("utf8").split(/\r?\n/);
    const tail = rawLines.slice(-clamped).map(redactLogLine);
    return { key, path: filePath, exists: true, lines: tail, sizeBytes: stat.size };
  } finally {
    fs.closeSync(fd);
  }
}
