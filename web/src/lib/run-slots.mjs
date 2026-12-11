

export const HEAVY_RUN_KINDS = new Set(["evaluate", "pdf"]);
export const DEFAULT_MAX_PARALLEL_RUNS = 3;
export const MAX_PARALLEL_RUNS_KEY = "career-ops:max-parallel-runs";

export function parseMaxParallelRuns(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 20 ? n : DEFAULT_MAX_PARALLEL_RUNS;
}

export function createRunSlots(getLimit) {
  let active = 0;
  
  const queue = [];

  function pump() {
    while (active < getLimit() && queue.length) {
      active++;
       (queue.shift())();
    }
  }

  return {
    
    acquire(kind, onQueued) {
      if (!HEAVY_RUN_KINDS.has(kind)) return Promise.resolve(() => {});
      return new Promise((resolve) => {
        let released = false;
        const release = () => {
          if (released) return;
          released = true;
          active = Math.max(0, active - 1);
          pump();
        };
        queue.push(() => resolve(release));
        if (active >= getLimit()) onQueued?.(queue.length);
        pump();
      });
    },
    get active() {
      return active;
    },
    get waiting() {
      return queue.length;
    },
  };
}
