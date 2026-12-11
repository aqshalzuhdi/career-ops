
export function followupsSummarySlot({ pending, filtering, hasSummary, due }) {
  if (filtering) return "hidden";
  if (pending) return "reserved";
  if (!hasSummary) return "hidden";
  if (due > 0) return "narrative";
  return "reserved";
}
