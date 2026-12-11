

const RESPONSIVENESS = {
  "responded-before": {
    kind: "finding",
    headline: "They have replied to you before",
    detail: "At least one application here moved past Applied.",
  },
  "silent-on-you": {
    kind: "finding",
    headline: "No reply so far",
    detail: "Applications here have passed the courtesy window without an answer.",
  },
  mixed: {
    kind: "finding",
    headline: "Mixed - replied to some, not others",
    detail: null,
  },
  "no-history": {
    kind: "absence",
    headline: "No history with this company yet",
    detail: "Nothing here has reached a stage that would show a reply either way.",
  },
};

const CHURN = {

  "reposts-detected": {
    kind: "finding",
    headline: "This company has re-listed roles",
    detail: "Repeat postings were found in this company’s scan history; they may concern a different role.",
  },
  "none-detected": {
    kind: "absence",
    headline: "No repeat postings found",
    detail: "Scan history was checked and no repeat postings were found for this company.",
  },
  "no-scan-data": {
    kind: "not-checked",
    headline: "Repeat postings not checked",
    detail: "No scan history is loaded, so this says nothing either way.",
  },
  "aggregator-not-evaluated": {
    kind: "not-checked",
    headline: "Repeat postings not checked",
    detail: "This is a job aggregator, where re-listing is normal and not a signal.",
  },
};

export function companyCardModel(payload) {
  const empty = {
    available: false,
    reason: typeof payload?.reason === "string" ? payload.reason : "unavailable",
    company: null,
    responsiveness: null,
    churn: null,
    facts: [],
    explanations: [],
  };
  if (!payload?.available || !payload.card) return empty;

  const card = payload.card;
  return {
    available: true,
    reason: null,
    company: typeof card.company === "string" ? card.company : null,
    responsiveness: card.metadata?.sources?.tracker === false
      ? { kind: "not-checked", headline: "Company history not checked", detail: "The tracker was not loaded, so this says nothing either way." }
      : verdictFor(RESPONSIVENESS, card.responsiveness?.label),
    churn: verdictFor(CHURN, card.postingChurn?.label),
    facts: Array.isArray(card.responsiveness?.facts) ? card.responsiveness.facts : [],
    explanations: Array.isArray(card.explanations) ? card.explanations.filter((e) => typeof e === "string") : [],
  };
}

export function verdictFor(table, label) {
  if (typeof label !== "string" || label === "") return null;
  const hit = Object.hasOwn(table, label) ? table[label] : null;
  if (hit) return hit;
  return {
    kind: "not-checked",
    headline: "Not evaluated",
    detail: `The core reported “${label}”, which this view does not recognise yet.`,
  };
}

export function isConclusion(verdict) {
  return verdict?.kind === "finding" || verdict?.kind === "absence";
}

export function factLine(f) {
  if (!f || typeof f !== "object") return null;
  const bits = [];
  if (f.num !== undefined && f.num !== null && String(f.num).trim() !== "") bits.push(`#${String(f.num).trim()}`);

  if (Number.isFinite(f.silentDays)) {
    const evaluationDate = f.dateBasis === "evaluation-date";
    bits.push(evaluationDate ? "no reply recorded" : `no reply in ${Math.trunc(f.silentDays)} days`);
    if (typeof f.appliedDate === "string" && f.appliedDate.trim() !== "") {
      bits.push(evaluationDate ? `evaluated ${f.appliedDate.trim()} (${Math.trunc(f.silentDays)} days ago)` : `applied ${f.appliedDate.trim()}`);
    }
    if (Number.isFinite(f.followupsSent) && f.followupsSent > 0) {
      bits.push(`${Math.trunc(f.followupsSent)} follow-up${f.followupsSent === 1 ? "" : "s"} sent`);
    }
  } else {
    if (typeof f.outcome === "string" && f.outcome.trim() !== "") bits.push(f.outcome.trim());
    const date = typeof f.date === "string" && f.date.trim() !== "" ? f.date.trim() : null;
    if (date) bits.push(date);
  }

  if (f.stale === true) bits.push("stale");

  return bits.length > 1 ? bits.join(" · ") : null;
}
