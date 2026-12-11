

export function scheduledScansBody(phase, jobCount) {
  if (phase === "loading" && jobCount === 0) return "loading";
  if (phase === "error" && jobCount === 0) return "error";
  if (jobCount === 0) return "empty";
  return "list";
}
