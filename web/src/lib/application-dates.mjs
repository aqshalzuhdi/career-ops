
export function appliedDatesByRow(applications, statusLogText, core) {

  const ledger = core.statusLogAppliedDates(statusLogText ?? "");
  const dates = new Map();
  for (const app of applications) {
    const num = /^\d+$/.test(String(app.n ?? "")) ? Number(app.n) : NaN;
    const { appliedDate, appDateSource } = core.resolveAppliedDate(app, ledger.get(num) ?? null);
    dates.set(app.n, appDateSource === "evaluation-date-fallback" ? "" : appliedDate ?? "");
  }
  return dates;
}
