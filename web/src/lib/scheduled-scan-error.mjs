

const MAX_LENGTH = 300;
const CAUSE_LINE = /^(?:Fatal|[A-Za-z]*Error)\b(?:\s*\[[A-Z][A-Z0-9_]*\])?\s*:/;
const NOISE_LINE = /^\s+at\s|^Node\.js v\d/;

export function stderrCause(stderr) {
  const lines = String(stderr || "").split(/\r?\n/).map((line) => line.trimEnd()).filter((line) => line.trim());
  const cause = lines.findLast((line) => CAUSE_LINE.test(line))
    || lines.findLast((line) => !NOISE_LINE.test(line));
  return cause ? cause.trim().slice(0, MAX_LENGTH) : "";
}

export function scanFailureMessage(result, { timeoutMs } = {}) {
  const error = result?.error;
  if (error?.code === "ETIMEDOUT") {
    const minutes = timeoutMs ? Math.round(timeoutMs / 60_000) : null;
    return minutes ? `Scanner timed out after ${minutes} minutes.` : "Scanner timed out.";
  }
  if (error) return String(error.message || error).split(/\r?\n/)[0].slice(0, MAX_LENGTH) || "Scan failed";
  const cause = stderrCause(result?.stderr);
  if (cause) return cause;
  if (result?.signal) return `Scanner stopped by ${result.signal}.`;
  return `scanner exit ${result?.status ?? "unknown"}`;
}
