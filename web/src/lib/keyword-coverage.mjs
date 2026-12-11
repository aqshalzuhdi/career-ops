

export function splitTiers(result) {
  return [
    {
      key: "covered",
      label: "Covered",
      hint: "matched in the CV",
      terms: arr(result?.present),
    },
    {
      key: "missing",
      label: "Missing",
      hint: "keyword unmatched. Your CV may describe the skill in other words.",
      terms: arr(result?.missing),
    },
  ];
}

export function coverageModel(payload) {
  if (!payload?.available || !payload.result) {
    return {
      available: false,
      reason: typeof payload?.reason === "string" ? payload.reason : "unavailable",
      total: 0,
      presentCount: 0,
      coveragePct: null,
      tiers: [],
    };
  }

  const r = payload.result;
  const total = num(r.total);
  return {
    available: true,
    reason: null,
    total,
    presentCount: num(r.presentCount),

    coveragePct: total > 0 && Number.isFinite(r.coveragePct) ? r.coveragePct : null,
    tiers: splitTiers(r),
  };
}

export function coverageBand(pct) {
  if (pct === null || !Number.isFinite(pct)) return "unknown";
  if (pct >= 75) return "high";
  if (pct >= 50) return "mid";
  return "low";
}

function arr(v) {
  return Array.isArray(v) ? v.filter((t) => typeof t === "string" && t.trim() !== "") : [];
}
function num(v) {
  return Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0;
}
