
export function inboxScoreTarget(scored) {
  if (!scored) return { evaluated: false, href: null, showScore: false };
  const hasReport = typeof scored.reportN === "number";
  const evaluated = scored.running || scored.score != null || hasReport;
  if (!evaluated) return { evaluated: false, href: null, showScore: false };
  const showScore = !scored.running && scored.score != null;
  if (scored.running || !hasReport) {
    return { evaluated: true, href: `/jobs/${scored.jobId}`, showScore };
  }
  return { evaluated: true, href: `/pipeline/${scored.reportN}`, showScore };
}

export function canScoreInboxJob(scored) {
  return !scored?.needsReview && !inboxScoreTarget(scored).evaluated;
}

export function skippableJobs(jobs, scoreByUrl) {
  return jobs.filter((job) => !inboxScoreTarget(scoreByUrl.get(job.url)).evaluated);
}
