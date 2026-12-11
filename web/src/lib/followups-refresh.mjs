export const FOLLOWUPS_NETWORK_ERROR = "Couldn't refresh follow-ups. Check your connection.";

export function followupsAfterRefreshFailure(current) {
  if (current && typeof current === "object") {
    return { ...current, refreshFailed: true };
  }
  return {
    available: true,
    metadata: null,
    entries: [],
    upcoming: [],
    refreshFailed: true,
  };
}

export function followupsAfterServerError(body) {
  const error = typeof body?.error === "string" && body.error ? body.error : "The follow-ups request failed.";
  return { available: false, metadata: null, entries: [], upcoming: [], error };
}
