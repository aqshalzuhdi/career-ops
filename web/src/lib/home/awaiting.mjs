import { canonStatus } from "../status-alias.mjs";
import { applyLineLabel, flaggedPosting } from "../report-sections.mjs";

const baseStatus = (s) => String(s ?? "").replace(/\s+\d{4}-\d{2}-\d{2}\s*$/, "").trim();

export function localDay(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

function alreadyClosed(row, today) {
  const day = row?.closesAt;
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && day < today;
}

export function pickAwaitingDecision(applications, scoreOf, limit = 6, closedOf = () => false) {

  const rank = (s) => {
    const n = scoreOf(s ?? "");
    return Number.isNaN(n) ? -1 : n;
  };
  return applications

    .filter((a) => canonStatus(baseStatus(a.status)) === "EVALUATED")

    .sort((a, b) => Number(closedOf(a)) - Number(closedOf(b)) || rank(b.score) - rank(a.score) || (b.date || "").localeCompare(a.date || ""))
    .slice(0, limit);
}

const AWAITING_GROUPS = ["Recommended", "Check the posting first", "Below the apply line", "Not scored yet", "Closed"];

export function groupAwaiting(awaiting, legitimacyOf = () => undefined, closedOf = () => false) {
  const labelOf = (a) => (closedOf(a) ? "Closed" : applyLineLabel(a.score, legitimacyOf(a)) ?? "Not scored yet");
  return AWAITING_GROUPS
    .map((label) =>  ([label, awaiting.filter((a) => labelOf(a) === label)]))
    .filter(([, group]) => group.length > 0);
}

export function pickApplyNext(applications, scoreOf, decisionOf = () => "", legitimacyOf = () => "", today = localDay()) {
  const ordered = pickAwaitingDecision(applications, scoreOf, Infinity);
  return ordered.find((row) => decisionOf(row) === "Apply" && !flaggedPosting(legitimacyOf(row)) && !alreadyClosed(row, today)) ?? null;
}

export function includeApplyTarget(shown, target) {
  if (!target) return shown;
  if (shown.some((row) => row === target || (target.n != null && row.n === target.n))) return shown;
  return [...shown, target];
}
