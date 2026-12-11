

export function missingTrackedJob(record) {
  return !record?.hasApplication && !record?.hasReport;
}

export function missingWorker(input) {
  if (!input?.ready) return false;
  const ids = Array.isArray(input.ids) ? input.ids : [];
  return !ids.includes(input.id);
}
