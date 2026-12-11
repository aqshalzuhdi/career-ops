

import { statusToken } from "./pipeline-sankey.mjs";

const CLOSED_NOTE = /\bposting closed \d{4}-\d{2}-\d{2}\b/i;

const UNAPPLIED = new Set(["EVALUATED", "SPECULATIVE", "DISCARDED", "SKIP"]);
const OPEN_DECISION = new Set(["EVALUATED", "SPECULATIVE"]);

const INACTIVE = new Set(["DISCARDED", "SKIP"]);

export function hideableStatus(status) {
  return UNAPPLIED.has(statusToken(status));
}

export function openDecisionStatus(status) {
  return OPEN_DECISION.has(statusToken(status));
}

export function rowHiddenReason(row, age) {
  if (!hideableStatus(row.status)) return null;
  return CLOSED_NOTE.test(row.notes ?? "") || age?.open?.state === "closed" ? "closed" : null;
}

export function tabHidesRows(tab) {
  return !INACTIVE.has(tab);
}

export function isHiddenRow(row, hidden) {
  return Boolean(hidden[row.n]) && hideableStatus(row.status);
}

export function listedRows(rows, hidden, tab, showHidden) {
  if (showHidden || !tabHidesRows(tab)) return rows;
  return rows.filter((r) => !isHiddenRow(r, hidden) && (tab !== "ALL" || !INACTIVE.has(statusToken(r.status))));
}
