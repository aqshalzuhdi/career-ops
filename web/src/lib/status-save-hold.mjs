

export function reduceHeldSave(holds, event) {
  if (event.type === "clear") {
    if (!holds.has(event.key)) return holds;
    const next = new Map(holds);
    next.delete(event.key);
    return next;
  }
  if (event.type === "start") {
    const prev = holds.get(event.key);
    if (prev?.phase === "pending" && prev.status === event.status && prev.n === event.n) return holds;
    const next = new Map(holds);
    next.set(event.key, { phase: "pending", status: event.status, n: event.n });
    return next;
  }
  if (event.type === "fail") {
    const prev = holds.get(event.key);
    if (prev?.phase === "failed" && prev.error === event.error && prev.n === event.n) return holds;
    const next = new Map(holds);
    next.set(event.key, { phase: "failed", error: event.error, n: event.n });
    return next;
  }
  return holds;
}

export function clearHeldSaves(holds, keys) {
  let next = holds;
  for (const key of keys) {
    if (next.get(key)?.phase === "pending") continue;
    next = reduceHeldSave(next, { type: "clear", key });
  }
  return next;
}

export function excludeInFlightStatusRows(rows, holds, keyOf) {
  const write = [];
  const inFlight = [];
  for (const row of rows) {
    if (holds.get(keyOf(row))?.phase === "pending") inFlight.push(row);
    else write.push(row);
  }
  return { write, inFlight };
}

export function offscreenStatusFailures(holds, mountedKeys) {
  const visible = new Set(mountedKeys);
  const failures = [];
  for (const [key, hold] of holds) {
    if (hold.phase === "failed" && !visible.has(key)) {
      failures.push({ key, n: hold.n, error: hold.error });
    }
  }
  return failures;
}
