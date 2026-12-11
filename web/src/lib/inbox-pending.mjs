import { canonicalJobKey } from "./core/url-key.mjs";
import { readTrackerUrl } from "./posting-url.mjs";

export function reconcileInbox(inbox, applications) {
  const tracked = new Set(applications
    .map((app) => canonicalJobKey(readTrackerUrl(app.url)))
    .filter(Boolean));
  return inbox.map((job) => {
    const key = canonicalJobKey(job.url);
    return !job.done && key && tracked.has(key) ? { ...job, done: true } : job;
  });
}

export function pendingInbox(inbox) {
  const seen = new Set();
  const out = [];
  for (const j of inbox) {
    const key = canonicalJobKey(j.url) || j.url;
    if (j.done || seen.has(key)) continue;
    seen.add(key);
    out.push(j);
  }
  return out;
}
