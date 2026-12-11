
export function trackerEmptyMessage({ shape, query, min, tab }) {
  if (shape === "malformed") {
    return {
      kind: "malformed",
      title: "Tracker file is not a table",
      detail: "data/applications.md is not a tracker table. The file was not changed.",
    };
  }
  if (shape === "rows") {
    return {
      kind: "filtered",
      title: "No matches",
      detail: "Try a different tab or clear the search.",
    };
  }
  return {
    kind: "empty",
    title: "No applications yet",
    detail: "Evaluated and added roles will show up here.",
  };
}
