
export function canReviewIngest(base) {
  return base !== null;
}

export function planIngestSave(base, opts = {}) {
  if (!base) return { post: false, reason: "missing" };
  if (opts.conflict) return { post: false, reason: "conflict" };
  return { post: true, base };
}
