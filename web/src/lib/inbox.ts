

import type { AtsSource } from "@/lib/explore";
import { explicitSeniority, SENIORITY_ORDER as BASE_ORDER } from "./seniority.mjs";

export function sourceFromUrl(url: string): AtsSource | null {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  const domainIs = (base: string) => host === base || host.endsWith(`.${base}`);
  if (domainIs("greenhouse.io")) return "greenhouse";
  if (domainIs("lever.co")) return "lever";
  if (domainIs("ashbyhq.com")) return "ashby";
  if (domainIs("myworkdayjobs.com") || domainIs("workday.com")) return "workday";
  return null;
}

export type Seniority = (typeof BASE_ORDER)[number];
export const SENIORITY_ORDER: Seniority[] = [...BASE_ORDER];
export const SENIORITY_LABEL: Record<Seniority, string> = {
  lead: "Lead / Mgr",
  staff: "Staff+",
  senior: "Senior",
  mid: "Mid",
  junior: "Junior",
  intern: "Intern",
};

export function seniorityFromTitle(title: string): Seniority | null {
  const explicit = explicitSeniority(title);
  if (explicit) return explicit;

  if (/\b(engineer|developer|scientist|designer|analyst|manager|specialist|consultant)\b/.test(` ${title.toLowerCase()} `)) return "mid";
  return null;
}

const GLOBAL_REMOTE = /\b(worldwide|world wide|global|globally)\b/i;
const ANYWHERE = /\banywhere\b/i;
function isUniversalRemote(loc: string): boolean {
  if (GLOBAL_REMOTE.test(loc)) return true;
  if (!ANYWHERE.test(loc)) return false;

  const scoped = loc.match(/\banywhere\b\s+in\s+(.+)/i);
  return !scoped || /^the\s+world\b|^world\b/i.test(scoped[1].trim());
}
const BARE_REMOTE = /^\s*(?:remote|remoto)\s*$/i;

function regionMatches(loc: string, region: string): boolean {
  const r = region.trim().toLowerCase();
  if (!r) return false;
  const escaped = r.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z])${escaped}($|[^a-z])`, "i").test(loc);
}

export function eligibilityFromLocation(
  location: string | undefined,
  authorizedRegions: string[] = [],
): "ok" | "warn" | null {
  if (!location) return null;
  const loc = location.toLowerCase();
  if (isUniversalRemote(loc)) return "ok";
  if (authorizedRegions.some((r) => regionMatches(loc, r))) return "ok";
  if (BARE_REMOTE.test(loc)) return null;
  return authorizedRegions.length > 0 ? "warn" : null;
}

export function daysSince(iso: string | undefined, now: number): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const then = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(then)) return null;
  const current = new Date(now);
  const today = Date.UTC(current.getFullYear(), current.getMonth(), current.getDate());
  const days = Math.round((today - then) / 86_400_000);

  return days < 0 ? 0 : days;
}

export function postedAgo(postedAt: string, now: number): string {
  const days = daysSince(postedAt, now);
  if (days == null) return "";
  return days === 0 ? "today" : days === 1 ? "1d ago" : `${days}d ago`;
}

export const FRESHNESS_WINDOWS = [
  { label: "24h", days: 1 },
  { label: "3d", days: 3 },
  { label: "7d", days: 7 },
  { label: "14d", days: 14 },
  { label: "30d", days: 30 },
] as const;
