const STATUS_KEY = {
  "1": "Evaluated",
  "2": "Applied",
  "3": "Responded",
  "4": "Interview",
  "5": "Offer",
  "6": "Rejected",
  "7": "Discarded",
  "8": "SKIP",
};

export function trackerCommand(input) {

  if (!input || input.typing || input.composing || input.metaKey || input.ctrlKey || input.altKey || input.pending) return null;

  if (input.key === "j") return { name: "next" };
  if (input.key === "k") return { name: "prev" };
  if (input.repeat) return null;
  const status = STATUS_KEY[input.key];
  if (status) return { name: "status", status };
  return null;
}

export function trackerCursorIndex(keys, cursor) {
  if (cursor.index < 0) return -1;
  const current = keys.indexOf(cursor.key);
  return current >= 0 ? current : Math.min(cursor.index, keys.length - 1);
}

export function selectionAfterFailedSave(selectedKeys, attempted, failedNums, keyOf) {
  const saved = new Set();
  for (const row of attempted) {
    if (!failedNums.has(row.n)) saved.add(keyOf(row));
  }
  return selectedKeys.filter((key) => !saved.has(key));
}

export function rangeKeys(keys, anchor, target) {
  const start = keys.indexOf(anchor);
  const end = keys.indexOf(target);
  if (start < 0 || end < 0) return null;
  const [lo, hi] = start < end ? [start, end] : [end, start];
  return keys.slice(lo, hi + 1);
}
