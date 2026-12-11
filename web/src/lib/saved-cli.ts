import { keepIfInstalled, pickSoleInstalled } from "./cli-pick.mjs";
import { CONFIG_KEY, writeConfig } from "./config-events.mjs";

export { CONFIG_KEY } from "./config-events.mjs";

export function readSavedCliId(): string | null {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    const id = raw ? JSON.parse(raw).cliId : "";
    return typeof id === "string" && id ? id : null;
  } catch {
    return null;
  }
}

export function persistCliId(cliId: string) {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    const prev = raw ? JSON.parse(raw) : {};
    writeConfig(localStorage, typeof window === "undefined" ? null : window, {
      ...prev, mode: prev.mode || "cli", cliId,
    });
  } catch {
    
  }
}

export { pickDefaultInstalled, pickSoleInstalled } from "./cli-pick.mjs";

function isCliEntry(c: unknown): c is { id: string; installed?: boolean } {
  if (typeof c !== "object" || c === null) return false;
  const { id, installed } = c as { id?: unknown; installed?: unknown };
  return typeof id === "string" && id !== "" && (installed === undefined || typeof installed === "boolean");
}

const CLIS_TIMEOUT_MS = 5000;

export async function resolveCliId(
  onStale?: (stale: string, replacement: string | null) => void,
): Promise<string | null> {
  const saved = readSavedCliId();
  let clis: { id: string; installed?: boolean }[] | undefined;
  let remembered: string | null = null;
  try {

    const r = await fetch("/api/clis", { signal: AbortSignal.timeout(CLIS_TIMEOUT_MS) });
    if (r.ok) {
      const d = (await r.json()) as { clis?: { id: string; installed?: boolean }[]; remembered?: unknown };
      clis = d.clis;
      if (typeof d.remembered === "string") remembered = d.remembered;
    }
  } catch {

  }
  if (!Array.isArray(clis) || !clis.every(isCliEntry)) {

    return saved;
  }
  if (keepIfInstalled(saved, clis)) return saved;
  const fallback = keepIfInstalled(remembered, clis) || pickSoleInstalled(clis);

  if (fallback && readSavedCliId() === saved) persistCliId(fallback);
  if (saved) onStale?.(saved, fallback);
  return fallback;
}
