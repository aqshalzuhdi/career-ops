
export const READBACK_ISSUE_CODES = new Set(["fill-mismatch", "required-empty", "fill-unverified"]);

export function showPrefilledBanner(status, issues) {
  if (status !== "done") return false;
  return !(issues || []).some((issue) => READBACK_ISSUE_CODES.has(issue?.code));
}

export function readbackIssues(issues) {
  return (issues || []).filter((issue) => READBACK_ISSUE_CODES.has(issue?.code));
}

export function withoutReadbackIssues(issues) {
  return (issues || []).filter((issue) => !READBACK_ISSUE_CODES.has(issue?.code));
}
