

export function skillGapModel(payload, limit = 8) {
  if (!payload?.available || !payload.data) {
    return {
      available: false,
      reason: typeof payload?.reason === "string" ? payload.reason : "unavailable",
      gaps: [],
      caveats: [],
      blockers: [],
      skips: 0,
      reportsWithMachineSummary: 0,
      reportsRead: 0,
    };
  }

  const d = payload.data;
  const m = d.metadata ?? {};
  const gaps = (Array.isArray(d.gaps) ? d.gaps : [])
    .filter((g) => g && typeof g.skill === "string" && g.skill.trim() !== "")
    .slice(0, Math.max(1, Math.trunc(limit)));

  
  const caveats = [];

  if (gaps.length > 0 && m.knownSkillCount === 0) {
    caveats.push({
      kind: "no-known-skills",
      text:
        "No skills were recognised in your CV, so nothing could be subtracted as already-held - " +
        "some of these are probably skills you already have.",
    });
  }

  const withMs = num(m.reportsWithMachineSummary);
  const read = num(m.reportsRead);
  if (gaps.length > 0 && read > 0 && withMs * 2 < read) {
    caveats.push({
      kind: "thin-coverage",
      text:
        withMs === 0
          ? `None of the ${read} reports carry a Machine Summary - these come from Gap tables alone.`
          : `Based on ${withMs} of ${read} reports - the rest carry no Machine Summary to read gaps from.`,
    });
  }

  const sb = d.skipBlockers ?? {};
  const blockers = (Array.isArray(sb.blockers) ? sb.blockers : [])
    .filter((b) => b && typeof b.label === "string" && b.label.trim() !== "" && num(b.skips) > 0);

  return {
    available: true,
    reason: null,
    gaps,
    caveats,
    blockers,
    skips: num(sb.skips),
    reportsWithMachineSummary: withMs,
    reportsRead: read,
  };
}

export function barPct(gap, all) {
  const top = Math.max(...all.map((g) => (Number.isFinite(g.weightedScore) ? g.weightedScore : 0)), 0);
  if (top <= 0) return 0;
  const v = Number.isFinite(gap.weightedScore) ? gap.weightedScore : 0;
  return Math.max(2, Math.round((v / top) * 100));
}

const NUDGE = {
  learn: "Your CV does not show this. Learn it, or aim at roles that do not ask for it.",
  evidence: "Your CV shows some of this. If you have done more, add a bullet with the scope and the result.",
};

export function blockerText(b) {
  const parts = [];
  if (b.missing === b.skips) parts.push(`missing in all ${b.skips}`);
  else if (b.partial === b.skips) parts.push(`partial in all ${b.skips}`);
  else parts.push(`missing in ${b.missing}, partial in ${b.partial}`);
  if (b.closeCalls > 0) parts.push(`${b.closeCalls} scored 3.5 or higher`);
  return { verdict: parts.join(" · "), nudge: NUDGE[b.nudge] ?? NUDGE.learn };
}

function num(v) {
  return Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0;
}
