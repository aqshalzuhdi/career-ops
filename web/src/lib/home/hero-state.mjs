

const known = (ok, n) => (ok && Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0);

export function knownWork(input) {
  const overdue = known(!input.followupsError, input.overdue);
  const fresh = known(!input.freshError, input.newThisWeek);
  const awaiting = known(true, input.awaitingCount);
  return overdue + fresh + awaiting;
}

export function resolveHeroState(input) {
  if (input.followupsLoading || input.freshLoading) return 'loading';
  const work = knownWork(input);
  const failed = input.followupsError || input.freshError;
  if (failed) return work > 0 ? 'queue-partial' : 'unavailable';
  return work > 0 ? 'queue' : 'all-clear';
}

export function mayClaimAllClear(state) {
  return state === 'all-clear';
}

export function displayCounts(input) {
  return {
    overdue: known(!input.followupsError, input.overdue),
    newThisWeek: known(!input.freshError, input.newThisWeek),
  };
}

export function showsQueue(state) {
  return state === 'queue' || state === 'queue-partial';
}

export function missingSourceLabel(input) {
  if (input.followupsError && input.freshError) return 'Follow-ups and new matches';
  if (input.followupsError) return 'Follow-ups';
  if (input.freshError) return 'New matches';
  return null;
}
