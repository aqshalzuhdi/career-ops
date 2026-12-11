
export function checkboxSelections(value, options) {
  const tidy = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
  const key = (text) => tidy(text).toLowerCase();
  const known = (Array.isArray(options) ? options : []).map(tidy).filter(Boolean);
  const trimmed = tidy(value);
  if (!trimmed) return [];
  const exact = known.find((option) => key(option) === key(trimmed));
  if (exact) return [exact];

  const sorted = [...known].sort((a, b) => b.length - a.length);
  const wanted = [];
  let rest = trimmed;
  while (rest) {
    const hit = sorted.find((option) => {
      const remaining = key(rest);
      const optionKey = key(option);
      return remaining === optionKey || remaining.startsWith(`${optionKey},`);
    });
    if (!hit) {
      const comma = rest.indexOf(",");
      if (comma === -1) {
        wanted.push(rest);
        break;
      }
      const piece = rest.slice(0, comma).trim();
      if (piece) wanted.push(piece);
      rest = rest.slice(comma + 1).trim();
      continue;
    }
    wanted.push(hit);
    if (key(rest) === key(hit)) break;
    const escaped = hit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const next = rest.replace(new RegExp(`^\\s*${escaped}\\s*,\\s*`, "i"), "");
    if (next === rest) {
      wanted.push(rest);
      break;
    }
    rest = tidy(next);
  }
  return wanted;
}

export function checkboxOptionWanted(wanted, option) {
  const shown = String(option ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return (Array.isArray(wanted) ? wanted : []).some((part) => String(part).toLowerCase() === shown);
}

export async function confirmCheckbox(setChecked, isChecked, want) {
  try {
    await setChecked(want, { timeout: 3000 });
    return true;
  } catch {
    try {
      await setChecked(want, { force: true, timeout: 1000 });
    } catch {

    }
    let seen = null;
    try {
      seen = await isChecked({ timeout: 1000 });
    } catch {
      seen = null;
    }
    return seen === want;
  }
}
