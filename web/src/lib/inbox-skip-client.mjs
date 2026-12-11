
export function createInboxSkipActions(persistSkip, onSkipFailure) {
  let undoRequested = false;
  return {
    skip: async () => {
      try {
        await persistSkip(true);
      } catch (error) {
        if (!undoRequested) onSkipFailure(error);
      }
    },
    undo: () => {
      undoRequested = true;
      return persistSkip(false);
    },
  };
}

export function reportSkipRejections(tasks, onReject) {
  return Promise.allSettled(tasks.map((task, index) => Promise.resolve(task).catch(() => {
    onReject(index);
  }))).then(() => {});
}

export function restoreSkippedUrls(urls, persist, onRestored) {
  const failures = [];
  return Promise.all(urls.map((url) => Promise.resolve()
    .then(() => persist(url))
    .then(() => { onRestored(url); })
    .catch((error) => { failures.push(error); }),
  )).then(() => {
    if (failures.length === 0) return;
    const error = failures[0];
    if (error instanceof Error) throw error;
    throw new Error("Could not undo every skip. Please try again.");
  });
}

export function queueInboxSkip(chains, url, done, request = fetch) {
  const next = (chains.get(url) ?? Promise.resolve()).then(async () => {
    const response = await request("/api/inbox/skip", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, done }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(typeof result?.error === "string" ? result.error : "Could not save the inbox change. Please try again.");
    }
    if (result?.ok !== true || result.done !== done) {
      throw new Error("Could not confirm the inbox change. Please try again.");
    }
  });

  const settled = next.catch(() => {});
  chains.set(url, settled);
  void settled.then(() => { if (chains.get(url) === settled) chains.delete(url); });
  return next;
}
