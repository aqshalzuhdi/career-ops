
export function homeFollowupRemainder(shownCount, dueCount) {
  const shown = Math.max(0, Math.trunc(Number(shownCount) || 0));
  const dueRaw = Number(dueCount);
  const due = Number.isFinite(dueRaw) ? Math.max(0, Math.trunc(dueRaw)) : shown;
  const total = Math.max(shown, due);
  return { shown, hidden: total - shown, total };
}
