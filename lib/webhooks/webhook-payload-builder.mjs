/**
 * Generate a deterministic idempotency event ID for scheduled scan webhooks.
 *
 * @param {object} params
 * @param {string} params.jobId
 * @param {string} params.runId
 * @param {string} params.eventType
 * @param {number} [params.chunkIndex]
 * @returns {string}
 */
export function buildEventId({ jobId, runId, eventType, chunkIndex = 0 }) {
  const clean = (v) => String(v || "unknown").replace(/[^a-zA-Z0-9._-]/g, "_");
  return `scheduled-scan:${clean(jobId)}:${clean(runId)}:${clean(eventType)}:${Number(chunkIndex) || 0}`;
}

/**
 * Build bounded, idempotent webhook event payloads from matched scan jobs.
 *
 * @param {object} params
 * @param {string} params.jobId
 * @param {string} params.runId
 * @param {{ enabled?: boolean, deliveryMode?: "per_run" | "per_job", matchPolicy?: "new_only" | "all_matches", notifyOnEmpty?: boolean }} params.webhookConfig
 * @param {Record<string, unknown>} [params.summary]
 * @param {Array<Record<string, unknown>>} [params.jobs]
 * @param {number} [params.chunkSize]
 * @returns {Array<{ eventId: string, eventType: string, chunkIndex: number, payload: Record<string, unknown> }>}
 */
export function buildScheduledScanWebhookEvents({
  jobId,
  runId,
  webhookConfig,
  summary = {},
  jobs = [],
  chunkSize = 25,
}) {
  if (!webhookConfig || !webhookConfig.enabled) return [];

  const now = new Date().toISOString();
  const safeJobs = Array.isArray(jobs) ? jobs : [];
  const deliveryMode = webhookConfig.deliveryMode === "per_job" ? "per_job" : "per_run";

  if (safeJobs.length === 0) {
    if (!webhookConfig.notifyOnEmpty) return [];
    const eventType = "scheduled_scan.completed";
    const eventId = buildEventId({ jobId, runId, eventType, chunkIndex: 0 });
    return [
      {
        eventId,
        eventType,
        chunkIndex: 0,
        payload: {
          event: eventType,
          eventId,
          jobId,
          runId,
          status: "completed",
          generatedAt: now,
          summary: {
            jobsFound: Number(summary.jobsFound ?? 0),
            jobsMatched: 0,
            jobsInserted: Number(summary.jobsInserted ?? 0),
          },
          jobs: [],
        },
      },
    ];
  }

  if (deliveryMode === "per_job") {
    const eventType = "scheduled_scan.job_matched";
    return safeJobs.map((job, idx) => {
      const eventId = buildEventId({ jobId, runId, eventType, chunkIndex: idx });
      return {
        eventId,
        eventType,
        chunkIndex: idx,
        payload: {
          event: eventType,
          eventId,
          jobId,
          runId,
          generatedAt: now,
          job,
        },
      };
    });
  }

  const eventType = "scheduled_scan.jobs_matched";
  const maxChunk = Math.max(1, Math.min(100, Number(chunkSize) || 25));
  const events = [];
  for (let i = 0; i < safeJobs.length; i += maxChunk) {
    const chunkIndex = Math.floor(i / maxChunk);
    const slice = safeJobs.slice(i, i + maxChunk);
    const eventId = buildEventId({ jobId, runId, eventType, chunkIndex });
    events.push({
      eventId,
      eventType,
      chunkIndex,
      payload: {
        event: eventType,
        eventId,
        jobId,
        runId,
        status: "completed",
        generatedAt: now,
        chunk: {
          index: chunkIndex,
          size: slice.length,
          totalJobs: safeJobs.length,
        },
        summary: {
          portalsScanned: Number(summary.portalsScanned ?? 0),
          jobsFound: Number(summary.jobsFound ?? safeJobs.length),
          jobsMatched: Number(summary.jobsMatched ?? safeJobs.length),
          jobsInserted: Number(summary.jobsInserted ?? 0),
          duplicatesSkipped: Number(summary.duplicatesSkipped ?? 0),
        },
        jobs: slice,
      },
    });
  }
  return events;
}
