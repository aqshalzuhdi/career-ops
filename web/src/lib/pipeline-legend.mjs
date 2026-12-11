import { PIPELINE_TABS } from "./pipeline-navigation.mjs";
import { scoreLegend } from "./score-claims.mjs";

export const TAB_MEANING = Object.freeze({
  INBOX: "Roles the scans found that have no score yet. Score them, save them, or skip them.",
  ALL: "Every active role in the tracker. Skipped and discarded roles are left out, and so is an evaluated or speculative role whose posting has closed. The Show button adds those back.",
  EVALUATED: "Scored, with a report. Waiting for your decision: apply or discard.",
  SPECULATIVE: "A pitch you sent for a role that has no posting.",
  APPLIED: "You sent the application.",
  RESPONDED: "The company replied. No interview yet.",
  ASSESSMENT: "An online test or screening step.",
  INTERVIEW: "You are interviewing.",
  OFFER: "You have an offer.",
  HIRED: "You took the job.",
  REJECTED: "The company said no.",
  DISCARDED: "You passed on it, or the posting closed.",
  SKIP: "The evaluation found it does not fit, often on a dealbreaker. No action needed.",
  OTHER: "Rows whose status is not one of the standard words.",
});

export function tabMeaning(tab) {
  return TAB_MEANING[tab] ?? "";
}

export function emptyStageTabs(counts, active) {
  return PIPELINE_TABS.filter((tab) => tab !== "INBOX" && tab !== "ALL" && tab !== "OTHER" && tab !== active && !(counts[tab] > 0));
}

export function scoreLegendSentence() {
  return scoreLegend().map((band) => `${band.range} is ${band.label.toLowerCase()}`).join(", ");
}

export function scoreCell(score) {
  const text = String(score ?? "").trim();
  if (/\d/.test(text) || /^[A-F][+-]?$/i.test(text)) return { scored: true, text };
  return { scored: false, text: "No score" };
}

export const NO_SCORE_KEY = "means the role has no evaluation score. Roles stopped before scoring, such as on a dealbreaker, also show it.";
export const NO_SCORE_TITLE = "No evaluation score. A role stopped before scoring also shows this.";
