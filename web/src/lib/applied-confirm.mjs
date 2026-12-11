export const APPLIED_CONFIRM_PROMPT = "Did you submit this application?";
export const APPLIED_CONFIRM_YES = "Yes, mark applied";

export function appliedSelectionToken(keys) {
  return [...keys].sort().join("\n");
}

export function appliedPromptStale({
  askedSelection = "",
  askedCursor = -1,
  askedCursorKey = "",
  selection = "",
  cursor = -1,
  cursorKey = "",
} = {}) {
  if (selection !== askedSelection) return true;
  if (selection !== "") return false;
  if (cursor !== askedCursor) return true;
  return cursorKey !== askedCursorKey;
}

export function statusEditAction(next, prev) {
  if (next === prev) return "keep";
  if (!appliedWriteAllowed({ status: next, confirmed: false }).write) return "ask";
  return "save";
}

export function appliedWriteAllowed({ status, confirmed = false } = {}) {
  if (status !== "Applied") return { write: true, prompt: null, yesLabel: null };
  if (confirmed === true) return { write: true, prompt: null, yesLabel: null };
  return { write: false, prompt: APPLIED_CONFIRM_PROMPT, yesLabel: APPLIED_CONFIRM_YES };
}
