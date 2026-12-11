

const DUE_URGENCIES = new Set(["urgent", "overdue"]);

export function isDue(entry) {
  return DUE_URGENCIES.has(entry?.urgency);
}

export function selectDueFollowups(entries, limit = 8) {
  const urgencyOrder = { urgent: 0, overdue: 1 };
  return (Array.isArray(entries) ? entries : [])
    .filter(isDue)
    .sort((a, b) => (urgencyOrder[a.urgency] ?? 9) - (urgencyOrder[b.urgency] ?? 9))
    .slice(0, limit);
}

function nextDateValue(entry) {
  const t = entry?.nextFollowupDate ? Date.parse(entry.nextFollowupDate) : NaN;
  return Number.isNaN(t) ? Infinity : t;
}

export function selectUpcomingFollowups(entries, limit) {
  const upcoming = (Array.isArray(entries) ? entries : [])
    .filter((e) => !isDue(e) && e?.nextFollowupDate)
    .sort((a, b) => nextDateValue(a) - nextDateValue(b));
  if (limit == null) return upcoming;
  return upcoming.slice(0, limit);
}

export function pickNextUpcoming(entries) {
  return selectUpcomingFollowups(entries)[0] ?? null;
}
