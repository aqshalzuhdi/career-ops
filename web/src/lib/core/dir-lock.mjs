

import { mkdirSync, rmSync, statSync, existsSync, writeFileSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { randomUUID } from 'crypto';

function errnoCode(err) {
  return  (err)?.code;
}

const configuredOwnerlessGraceMs = Number(process.env.CAREER_OPS_OWNERLESS_GRACE_MS);
export const OWNERLESS_GRACE_MS = Number.isFinite(configuredOwnerlessGraceMs) && configuredOwnerlessGraceMs > 0
  ? configuredOwnerlessGraceMs
  : 1_000;

const DEFAULT_MAX_WAIT_FACTOR = 10;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const READBACK_RETRIES = 5;
const READBACK_RETRY_MS = 10;

export function readLockOwner(lockDir) {
  let raw;
  try {
    raw = readFileSync(join(lockDir, 'owner.json'), 'utf-8');
  } catch (err) {
    const code = errnoCode(err);
    return { inspected: code === 'ENOENT' || code === 'ENOTDIR', owner: null };
  }
  try {
    return { inspected: true, owner: JSON.parse(raw) };
  } catch {

    return { inspected: true, owner: null };
  }
}

function statOrNull(dir) {
  try {
    return statSync(dir);
  } catch {
    return null;
  }
}

const GONE = Symbol('gone');

function statForIdentity(dir) {
  try {
    return statSync(dir);
  } catch (err) {
    return errnoCode(err) === 'ENOENT' ? GONE : null;
  }
}

function sameAsCreated(created, now) {
  if (now === GONE) return false;
  if (created === GONE || created === null || now === null) return null;
  return sameLockDirectory(created, now);
}

export function sameLockDirectory(left, right) {
  return left.dev === right.dev && left.ino === right.ino
    && (left.ino !== 0 || left.birthtimeMs === right.birthtimeMs);
}

export function isMkdirContention(err) {
  const code = errnoCode(err);
  return code === 'EEXIST' || code === 'EPERM' || code === 'EACCES';
}

export function isRmContention(err) {
  const code = errnoCode(err);
  return code === 'EPERM' || code === 'EACCES' || code === 'EBUSY' || code === 'ENOTEMPTY';
}

export function rmLockArtifactSync(dir) {
  try {
    rmSync(dir, { recursive: true, force: true });
    return true;
  } catch (err) {
    if (isRmContention(err)) return false;
    throw err;
  }
}

function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return errnoCode(err) === 'EPERM';
  }
}

export const RECOVER_STALE = 'stale';
export const RECOVER_VANISHED = 'vanished';
export const RECOVER_LIVE = 'live';

const activeTokens = new Set();

export function lockRecoveryVerdict(lockDir, staleMs) {
  const { inspected, owner } = readLockOwner(lockDir);

  if (!inspected) return RECOVER_LIVE;
  if (owner?.pid) {
    if (!processIsAlive(owner.pid)) return RECOVER_STALE;
    if (owner.pid !== process.pid || activeTokens.has(owner.token)) return RECOVER_LIVE;

  }
  try {
    return Date.now() - statSync(lockDir).mtimeMs > Math.max(staleMs, OWNERLESS_GRACE_MS)
      ? RECOVER_STALE
      : RECOVER_LIVE;
  } catch (err) {

    return errnoCode(err) === 'ENOENT' ? RECOVER_VANISHED : RECOVER_LIVE;
  }
}

export function createLockWaitPolicy(lockDir, { timeoutMs, retryMs, deadline, hardDeadline }) {
  let perHolderDeadline = deadline;
  
  let lastFingerprint;

  const ceiling = hardDeadline ?? Date.now() + timeoutMs * DEFAULT_MAX_WAIT_FACTOR;

  if (typeof ceiling !== 'number' || Number.isNaN(ceiling)) {
    throw new TypeError(
      `createLockWaitPolicy: hardDeadline must be a number or omitted, got ${String(hardDeadline)}`,
    );
  }

  const backoffMs = () => Math.max(0, Math.min(
    retryMs * (0.5 + Math.random()),
    ceiling - Date.now(),
    perHolderDeadline - Date.now(),
  ));

  const holderStillWedged = () => {
    if (Date.now() <= perHolderDeadline) return false;
    const fingerprint = lockFingerprint(lockDir);

    if (fingerprint !== null && fingerprint === lastFingerprint) return true;
    lastFingerprint = fingerprint;
    perHolderDeadline = Date.now() + timeoutMs;
    return false;
  };

  const noteWaiting = () => {
    if (lastFingerprint === undefined) lastFingerprint = lockFingerprint(lockDir);
  };

  const ceilingReached = () => Date.now() > ceiling;

  return { backoffMs, holderStillWedged, noteWaiting, ceilingReached };
}

function lockFingerprint(lockDir) {
  try {
    const st = statSync(lockDir);
    const { owner } = readLockOwner(lockDir);

    return `${owner?.token ?? ''}|${st.ino}|${st.birthtimeMs}`;
  } catch {
    return null;
  }
}

export class DirLockTimeoutError extends Error {
  
  constructor(lockDir, expiredMs) {
    super(`lock timeout: ${lockDir} held > ${expiredMs}ms`);
    this.name = 'DirLockTimeoutError';
    this.code = 'LOCK_TIMEOUT';
    this.lockDir = lockDir;
  }
}

const PASS_STAMPED = 'stamped';
const PASS_RECLAIMED = 'reclaimed';
const PASS_LOST_RACE = 'lost-race';
const PASS_BUSY = 'busy';

const SYNC_MAX_PASSES = 3;

function attemptDirLock(lockDir, state, options) {
  const { staleMs } = options;
  const recoverGuardDir = `${lockDir}.recover`;
  state.attempts++;

  try {
    mkdirSync(lockDir);
  } catch (err) {

    if (!isMkdirContention(err)) throw err;
    state.lastContentionError = err;
    state.onContention();

    let hasRecoverGuard = false;
    try {
      mkdirSync(recoverGuardDir);
      hasRecoverGuard = true;
    } catch (guardErr) {
      if (!isMkdirContention(guardErr)) throw guardErr;
      state.lastContentionError = guardErr;

      if (guardErr.code !== 'EEXIST') return PASS_BUSY;

      if (lockRecoveryVerdict(recoverGuardDir, staleMs) === RECOVER_STALE) {
        rmLockArtifactSync(recoverGuardDir);
      }
    }

    if (hasRecoverGuard) {
      try {
        options.onRecoverGuard?.();
      } catch {  }
      try {

        const judged = statOrNull(lockDir);
        if (judged && lockRecoveryVerdict(lockDir, staleMs) === RECOVER_STALE
          && sameLockDirectory(judged, statOrNull(lockDir) ?? {})) {
          if (rmLockArtifactSync(lockDir)) {
            state.staleRecovered = true;
            return PASS_RECLAIMED;
          }

        }
      } finally {
        rmLockArtifactSync(recoverGuardDir);
      }
    }
    return PASS_BUSY;
  }

  state.created = statForIdentity(lockDir);

  try {
    writeFileSync(join(lockDir, 'owner.json'), JSON.stringify({
      pid: process.pid,
      token: state.token,
      started_at: new Date().toISOString(),
      ...options.owner,
    }, null, 2), { flag: 'wx' });
  } catch (ownerErr) {

    const ownerCode = errnoCode(ownerErr);
    if (ownerCode === 'ENOENT' || ownerCode === 'EEXIST') return PASS_LOST_RACE;

    try {
      rmLockArtifactSync(lockDir);
    } catch {
      
    }
    throw ownerErr;
  }

  return PASS_STAMPED;
}

function* confirmStamp(lockDir, state) {
  let readBack = readLockOwner(lockDir);
  for (let retry = 0; !readBack.inspected && retry < READBACK_RETRIES; retry++) {
    yield READBACK_RETRY_MS;
    readBack = readLockOwner(lockDir);
  }

  const identity = sameAsCreated(state.created, statForIdentity(lockDir));
  return readBack.inspected
    ? readBack.owner?.token === state.token && identity !== false
    : identity === true;
}

async function settleAsync(steps) {
  let step = steps.next();
  while (!step.done) {
    await sleep(step.value);
    step = steps.next();
  }
  return step.value;
}

function settleSync(steps) {
  let step = steps.next();
  while (!step.done) {
    sleepSync(step.value);
    step = steps.next();
  }
  return step.value;
}

function newAttemptState(onContention = () => {}) {
  return { token: randomUUID(), attempts: 0, staleRecovered: false, lastContentionError: null, created: null, onContention };
}

function lockHandle(lockDir, state, startedAt, options) {
  activeTokens.add(state.token);
  return {
    lockDir,
    token: state.token,
    attempts: state.attempts,
    waitMs: Date.now() - startedAt,
    staleRecovered: state.staleRecovered,
    release: createRelease(lockDir, state.token, options.removeLock),
  };
}

export async function acquireDirLock(lockDir, options) {
  const { timeoutMs, retryMs, maxWaitMs } = options;
  const startedAt = Date.now();

  const hardDeadline = maxWaitMs === undefined ? undefined : startedAt + maxWaitMs;
  const ceilingMs = maxWaitMs ?? timeoutMs * DEFAULT_MAX_WAIT_FACTOR;

  const { backoffMs, holderStillWedged, noteWaiting, ceilingReached } = createLockWaitPolicy(lockDir, {
    timeoutMs, retryMs, deadline: startedAt + timeoutMs, hardDeadline,
  });

  const state = newAttemptState(noteWaiting);

  const buildTimeoutError = (expiredMs = timeoutMs) => {
    
    const info = { lockDir, expiredMs, owner: null, lastMkdirError: null, diagnosis: '' };
    try {
      const { inspected, owner } = readLockOwner(lockDir);
      info.owner = owner
        ? { pid: owner.pid, alive: processIsAlive(owner.pid), started_at: owner.started_at, heldMs: Date.parse(owner.started_at) ? Date.now() - Date.parse(owner.started_at) : null }

        : {
          pid: null,
          alive: null,
          note: !inspected ? 'owner.json exists but could not be read'
            : existsSync(lockDir) ? 'lock exists with no owner.json'
              : 'lock vanished before it could be read',
        };
      info.diagnosis = ` - owner=${JSON.stringify(info.owner)}`;
      const lastContentionError = state.lastContentionError;
      if (lastContentionError && lastContentionError.code !== 'EEXIST') {
        info.lastMkdirError = lastContentionError.code ?? null;
        info.diagnosis += `, last mkdir error=${lastContentionError.code} on ${lastContentionError.path ?? '?'}`;
      }
    } catch {  }
    return options.timeoutError ? options.timeoutError(info) : new DirLockTimeoutError(lockDir, expiredMs);
  };

  if (options.createParent) mkdirSync(dirname(lockDir), { recursive: true });

  for (;;) {

    if (ceilingReached()) throw buildTimeoutError(ceilingMs);

    const outcome = attemptDirLock(lockDir, state, options);
    if (outcome === PASS_STAMPED) {
      if (await settleAsync(confirmStamp(lockDir, state))) return lockHandle(lockDir, state, startedAt, options);

    } else if (outcome === PASS_RECLAIMED) {
      continue;
    }
    if (holderStillWedged()) throw buildTimeoutError();
    if (outcome !== PASS_BUSY) continue;

    await sleep(backoffMs());
  }
}

export function tryAcquireDirLockSync(lockDir, options) {
  const startedAt = Date.now();
  const state = newAttemptState();
  if (options.createParent) mkdirSync(dirname(lockDir), { recursive: true });
  for (let pass = 0; pass < SYNC_MAX_PASSES; pass++) {
    const outcome = attemptDirLock(lockDir, state, options);
    if (outcome === PASS_STAMPED && settleSync(confirmStamp(lockDir, state))) {
      return lockHandle(lockDir, state, startedAt, options);
    }
    if (outcome === PASS_BUSY) return null;
  }
  return null;
}

function createRelease(lockDir, token, removeLock = (path) => rmSync(path, { recursive: true, force: true })) {
  let released = false;
  
  let verifiedDir = null;

  const finish = () => {
    released = true;
    activeTokens.delete(token);
  };
  return function release() {
    if (released) return;
    if (verifiedDir) {

      let currentDir;
      try {
        currentDir = statSync(lockDir);
      } catch (err) {
        if (errnoCode(err) === 'ENOENT') {
          finish();
          return;
        }
        throw err;
      }
      if (!sameLockDirectory(verifiedDir, currentDir)) {
        finish();
        return;
      }
      const { owner } = readLockOwner(lockDir);
      if (owner && owner.token !== token) {
        finish();
        return;
      }
      if (!owner && existsSync(join(lockDir, 'owner.json'))) {
        throw new Error(`Cannot verify lock ownership at ${lockDir}`);
      }
    } else {
      let beforeRead;
      try {
        beforeRead = statSync(lockDir);
      } catch (err) {
        if (errnoCode(err) === 'ENOENT') {
          finish();
          return;
        }
        throw err;
      }
      const { owner } = readLockOwner(lockDir);
      if (owner?.token !== token) {
        if (owner) {
          finish();
          return;
        }
        throw new Error(`Cannot verify lock ownership at ${lockDir}`);
      }
      const afterRead = statSync(lockDir);
      if (!sameLockDirectory(beforeRead, afterRead)) {
        finish();
        return;
      }
      verifiedDir = afterRead;
    }
    try {
      removeLock(lockDir);
    } catch (rmErr) {
      if (!isRmContention(rmErr)) throw rmErr;
    }
    finish();
  };
}

export function releaseOrWarn(lock) {
  try {
    lock.release();
  } catch (err) {
    activeTokens.delete(lock.token);
    console.error(`Warning: lock cleanup failed at ${lock.lockDir}: ${/** @type {Error} */ (err).message}`);
  }
}
