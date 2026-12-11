
import { pathToFileURL } from "node:url";
import { postingUrl } from "./posting-url.mjs";
import { applyInboxSkip, inboxRowTarget, jobUrlFromRest, setInboxSkip as setInboxSkipWithLock } from "./core/inbox-skip.mjs";

export { postingUrl, applyInboxSkip, jobUrlFromRest };

const unlocked = (_pipelinePath, run) => run();

export async function setInboxSkip(pipelinePath, url, done, options = {}) {

  const parsed = inboxRowTarget(url);
  if (!parsed) return { ok: false, error: "invalid-url" };

  const lockModule = options.lockModule;
  if (!lockModule) return setInboxSkipWithLock(pipelinePath, parsed, done, unlocked);

  const mod = await import(/* webpackIgnore: true */ pathToFileURL(lockModule).href);
  if (typeof mod.withPipelineLock !== "function") {
    throw new Error("pipeline-lock.mjs has no withPipelineLock");
  }
  return setInboxSkipWithLock(pipelinePath, parsed, done, mod.withPipelineLock, {
    timeoutMs: options.timeoutMs ?? (Number(process.env.CAREER_OPS_WEB_LOCK_TIMEOUT_MS) || 5_000),
    retryMs: 50,
  });
}
