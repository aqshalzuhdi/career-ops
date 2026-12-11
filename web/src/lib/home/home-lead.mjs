
export function homeLead(hasWork) {
  return hasWork ? "queue" : "setup";
}

export function showFirstRunHome(phase, inboxCount) {
  return phase === "first-run" && inboxCount === 0;
}
