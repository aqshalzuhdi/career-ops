import fs from "node:fs";

export type AllowedLogKey = "co" | "cloudflared" | "co_sync";

const LOG_PATHS: Record<AllowedLogKey, string> = {
  co: "/tmp/co.log",
  cloudflared: "/var/log/cloudflared.log",
  co_sync: "/tmp/co-sync.log",
};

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
  const filePath = LOG_PATHS[key];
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
