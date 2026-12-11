

const DAY_MS = 86_400_000;
const isoDay = /^\d{4}-\d{2}-\d{2}$/;

const toUtc = (day) => {
  if (!isoDay.test(String(day ?? ""))) return null;
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== day ? null : t;
};

export function wholeDaysSince(from, today) {
  const a = toUtc(from);
  const b = toUtc(today);
  if (a === null || b === null || a > b) return null;
  return Math.round((b - a) / DAY_MS);
}

function postedDaysSince(postedAt, today) {
  const days = wholeDaysSince(postedAt, today);
  if (days !== null) return days;
  const a = toUtc(postedAt);
  const b = toUtc(today);
  return a !== null && b !== null && a - b === DAY_MS ? 0 : null;
}

export function awaitingAge(facts, today, closesAt = "") {
  const check = facts?.check ?? null;
  let checkedDays = check ? wholeDaysSince(check.day, today) : null;
  const pastClose = isoDay.test(closesAt) && closesAt < today;
  let state = "unchecked";
  if (check?.result === "expired") state = "closed";
  else if (pastClose) {

    state = "closed";
    checkedDays = null;
  } else if (check?.result === "active") state = "open";
  return {
    foundDays: wholeDaysSince(facts?.firstSeen, today),
    postedDays: postedDaysSince(facts?.postedAt, today),
    open: { state, checkedDays },
  };
}

export function agesByUrl(urls, lookup, today) {
  const out = {};
  for (const url of urls) out[url] = awaitingAge(lookup(url), today);
  return out;
}

const ago = (n) => (n === 0 ? "today" : `${n} ${n === 1 ? "day" : "days"} ago`);

export function ageLabels(age) {
  const { foundDays, postedDays, open } = age;
  return {
    found: foundDays === null ? "Found: unknown" : `Found ${ago(foundDays)}`,
    posted: postedDays === null ? "Posted: unknown" : `Posted ${ago(postedDays)}`,
    open:
      open.state === "closed" ? (open.checkedDays === null ? "Closed" : `Closed, checked ${ago(open.checkedDays)}`)
      : open.state === "open" ? `Open, checked ${open.checkedDays === null ? "earlier" : ago(open.checkedDays)}`
      : "Not checked",
  };
}
