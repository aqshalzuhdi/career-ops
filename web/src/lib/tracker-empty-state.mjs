

export function trackerEmptyState({ tabLabel, query, minScore, matchesInAll, hiddenMatches = 0, maxCommute = null }) {
  if (query) {
    if (tabLabel != null && matchesInAll > 0) return { kind: "elsewhere", count: matchesInAll };
    if (tabLabel != null && hiddenMatches > 0) return { kind: "hidden-elsewhere", count: hiddenMatches };
    return { kind: "no-match" };
  }
  if (maxCommute != null) return { kind: "over-commute" };
  return minScore != null ? { kind: "below-min" } : { kind: "empty-tab" };
}

export function trackerEmptyPresentation(state, { tabLabel, query, minScore, maxCommute = null }) {
  const clearSearch = { id: "clear-search", label: "Clear search" };
  const clearMin = { id: "clear-min", label: "Clear score filter" };
  const clearCommute = { id: "clear-commute", label: "Clear commute filter" };
  const withinCommute = maxCommute != null ? ` within a ${maxCommute} min commute` : "";
  switch (state.kind) {
    case "empty-tab":
      return { heading: tabLabel ? `No ${tabLabel} applications yet` : "No applications yet", actions: [] };
    case "elsewhere":
      return {
        heading: `No matches for “${query}” in ${tabLabel}`,
        actions: [{ id: "show-all", label: `Show ${state.count} in All` }, clearSearch],
      };
    case "hidden-elsewhere":
      return {
        heading: `No matches for “${query}” in ${tabLabel}`,
        actions: [{ id: "show-hidden", label: `Show ${state.count} hidden in All` }, clearSearch],
      };
    case "no-match":
      if (minScore != null) {
        return {
          heading: `No matches for “${query}” at score ${minScore.toFixed(1)} or higher${withinCommute}`,
          actions: [clearSearch, clearMin, ...(maxCommute != null ? [clearCommute] : [])],
        };
      }
      if (maxCommute != null) {
        return { heading: `No matches for “${query}”${withinCommute}`, actions: [clearSearch, clearCommute] };
      }
      return { heading: `No matches for “${query}”`, actions: [clearSearch] };
    case "below-min":
      return {
        heading: `No ${tabLabel ? `${tabLabel} ` : ""}applications score ${minScore?.toFixed(1)} or higher`,
        actions: [clearMin],
      };
    case "over-commute":
      return {
        heading: `No ${tabLabel ? `${tabLabel} ` : ""}applications${withinCommute}${minScore != null ? ` at score ${minScore.toFixed(1)} or higher` : ""}`,
        actions: minScore != null ? [clearCommute, clearMin] : [clearCommute],
      };
    default: {
      const unhandled =  (state);
      throw new Error(`Unknown tracker empty state: ${JSON.stringify(unhandled)}`);
    }
  }
}
