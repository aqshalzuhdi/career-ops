
export const INBOX_SORT_STORAGE_KEY = "career-ops:inbox-sort";
export const INBOX_SORT_MODES = Object.freeze(["fit", "newest"]);
export const DEFAULT_INBOX_SORT = "fit";

export function parseInboxSort(value) {
  return INBOX_SORT_MODES.includes( (value)) ?  (value) : DEFAULT_INBOX_SORT;
}

export function readInboxSort(storage) {
  try {
    return parseInboxSort(storage?.getItem(INBOX_SORT_STORAGE_KEY));
  } catch {
    return DEFAULT_INBOX_SORT;
  }
}

export function writeInboxSort(storage, mode) {
  if (!storage || !INBOX_SORT_MODES.includes( (mode))) return false;
  try {
    storage.setItem(INBOX_SORT_STORAGE_KEY,  (mode));
    return true;
  } catch {
    return false;
  }
}
