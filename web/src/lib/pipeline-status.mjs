
export function applicationKey(row) {
  return JSON.stringify([row.n, row.company, row.role, row.date, row.report]);
}

export function applySavedStatus(rows, saved) {
  return rows.map((row) => applicationKey(row) === saved.key ? { ...row, status: saved.status } : row);
}

export const STALE_ROW_MESSAGE = "This row changed in another session. Reload and choose again.";
const STALE_ROW_CODES = new Set(["status-changed", "row-changed"]);

export function isStaleRowError(error) {
  return error instanceof Error &&  (error).staleRow === true;
}

export async function saveStatus(target, current, next, request = fetch) {
  if (next === current) return null;
  const selector = typeof target === "object" && target !== null ? { n: target.n, expectReport: target.report } : { n: target };
  const response = await request("/api/status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...selector, status: next, ...(current ? { expectStatus: current } : {}) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (STALE_ROW_CODES.has(result?.code)) {
      const stale = new Error(STALE_ROW_MESSAGE);
      stale.staleRow = true;
      throw stale;
    }
    throw new Error(typeof result?.error === "string" ? result.error : "Could not save status. Please try again.");
  }

  if (result?.ok !== true || result.status !== next) {
    throw new Error("Could not confirm the saved status. Refresh before trying again.");
  }
  return result;
}

export async function undoStatus(n, request = fetch) {
  const response = await request("/api/status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ n, undo: true }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof result?.error === "string" ? result.error : "Could not undo. Please try again.");
  }
  if (result?.ok !== true || typeof result.status !== "string") {
    throw new Error("Could not confirm the undo. Refresh before trying again.");
  }
  return result.status;
}

export async function saveStatuses(rows, next, request = fetch) {
  const saved = [];
  const failed = [];
  for (const row of rows) {
    try {
      if (await saveStatus(row.n, row.status, next, request)) saved.push(row.n);
    } catch (e) {
      failed.push({ n: row.n, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { saved, failed };
}
