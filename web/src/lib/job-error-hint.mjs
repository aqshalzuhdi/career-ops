import {
  AUTH_FAILURE_RE,
  CLAUDE_CODE_TIP,
  KEY_FAILURE_RE,
  KEY_STATUS_RE,
  NOT_CONFIGURED_RE,
  RATE_LIMIT_RE,
  SIGN_IN_REQUEST_RE,
} from "./cli-failure-patterns.mjs";

const AUTH_PATTERN =
  /authenticat\w*|login|sign[ -]?in|credential|api[ -]?key|unauthorized|no cli configured/i;

const PARTIAL_RUN_PREFIX = "This run hit an error before finishing";

function nonAuthQuote(label) {
  const text = label.endsWith(CLAUDE_CODE_TIP) ? label.slice(0, -CLAUDE_CODE_TIP.length) : label;
  const match = text.match(/^(The CLI returned nothing\.|The CLI exited with an error\.) \((.*)\)$/);
  if (match) return match[2];
  if (!text.startsWith(PARTIAL_RUN_PREFIX)) return null;
  const open = text.indexOf(" (", PARTIAL_RUN_PREFIX.length);
  if (open === -1) return null;
  const detail = text.slice(open + 2);
  return detail.endsWith(")") ? detail.slice(0, -1) : detail;
}

function quoteIsSignIn(detail) {
  if (!detail || RATE_LIMIT_RE.test(detail)) return false;
  if (SIGN_IN_REQUEST_RE.test(detail)) return true;
  if (AUTH_FAILURE_RE.test(detail)) return true;

  if (NOT_CONFIGURED_RE.test(detail)) return true;
  if (!AUTH_PATTERN.test(detail)) return false;
  if (KEY_STATUS_RE.test(detail) && !KEY_FAILURE_RE.test(detail)) return false;
  return true;
}

const HINTS = {
  auth: { kind: "auth", text: "Sign your CLI in from Config, then re-run." },
  connection: { kind: "connection", text: "Lost connection to the local server - re-run." },
  interrupted: { kind: "interrupted", text: "The run was interrupted - re-run it." },
};

function lastStepLabel(job) {
  if (!job || job.status !== "error") return "";
  const steps = job.steps || [];
  return steps[steps.length - 1]?.label ?? "";
}

export function jobErrorHint(job) {
  const label = lastStepLabel(job);
  if (!label) return null;
  if (label === "Connection error") return HINTS.connection;
  if (label === "Interrupted (page reloaded)") return HINTS.interrupted;

  if (RATE_LIMIT_RE.test(label)) return null;
  const quoted = nonAuthQuote(label);
  if (quoted !== null) return quoteIsSignIn(quoted) ? HINTS.auth : null;
  if (AUTH_PATTERN.test(label)) return HINTS.auth;
  return null;
}
