
export function inboxCommand(input) {
  if (!input || input.typing || input.composing || input.metaKey || input.ctrlKey || input.altKey) return null;
  const key = input.key;

  if (key === "j") return "next";
  if (key === "k") return "prev";
  if (input.repeat) return null;
  if (key === "s" || key === "S") return "save";
  if ((key === "x" || key === "X") && input.shiftKey && (input.selected ?? 0) > 0) return "skip-selected";
  if (key === "x" || key === "X") return "skip";
  return null;
}

const NOT_TYPING_INPUTS = new Set(["checkbox", "radio", "button", "submit", "reset"]);

export function typingFromTarget(target) {
  if (!target) return false;
  if (target.closestDialog) return true;
  const tag = String(target.tagName || "").toUpperCase();
  if (tag === "INPUT") return !NOT_TYPING_INPUTS.has(String(target.type || "text").toLowerCase());
  return tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable === true;
}

export function moveCursor(index, count, delta) {
  if (count <= 0) return -1;
  const start = index < 0 ? (delta < 0 ? count - 1 : 0) : index + delta;
  return Math.max(0, Math.min(count - 1, start));
}

export function selectionWithout(selected, url) {
  if (!(selected instanceof Set) || !selected.has(url)) return selected;
  const next = new Set(selected);
  next.delete(url);
  return next;
}

export function cursorAfterRemoval(index, removedIndex) {
  if (removedIndex < index) return index - 1;
  return index;
}
