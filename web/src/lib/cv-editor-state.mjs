

export function initialEditor() {
  return {
    phase: "loading",
    content: "",
    saved: "",
    inflight: null,
    error: null,
    exists: false,
    snapshotPrior: true,
    conflict: false,
  };
}

export function editorReducer(state, action) {
  switch (action.type) {
    case "loaded": {
      const server = typeof action.content === "string" ? action.content : "";
      const draft = action.draft;
      const bases = [];
      if (draft && typeof draft.base === "string") bases.push(draft.base);
      if (draft && typeof draft.inflight === "string" && !bases.includes(draft.inflight)) bases.push(draft.inflight);
      const restore =
        !!draft &&
        typeof draft.content === "string" &&
        bases.includes(server) &&
        draft.content !== server;
      return {
        phase: "ready",
        content: restore ? draft.content : server,
        saved: server,
        inflight: null,
        error: null,
        exists: action.exists === true || server.length > 0,
        snapshotPrior: true,
        conflict: false,
      };
    }
    case "load-failed":
      return { ...initialEditor(), phase: "load-error", error: action.error };
    case "edit":
      if (state.phase !== "ready") return state;
      return {
        ...state,
        content: action.content,
        error: state.conflict ? state.error : null,
        snapshotPrior: state.content === state.saved ? true : state.snapshotPrior,
      };
    case "save-start":
      if (state.phase !== "ready") return state;
      if (state.inflight !== null) return state;
      if (action.content !== state.content || action.content === state.saved) return state;
      return { ...state, inflight: action.content };
    case "save-ok":
      if (action.content !== state.inflight) return state;
      return { ...state, inflight: null, saved: action.content, exists: true, error: null, snapshotPrior: false, conflict: false };
    case "imported": {
      if (state.phase !== "ready") return state;
      const content = typeof action.content === "string" ? action.content : "";
      return {
        phase: "ready",
        content,
        saved: content,
        inflight: null,
        error: null,
        exists: true,
        snapshotPrior: true,
        conflict: false,
      };
    }
    case "save-failed":
      if (action.content !== state.inflight) return state;

      if (action.conflict) return { ...state, inflight: null, conflict: true, error: action.error };

      return { ...state, inflight: null, error: state.content === action.content ? action.error : null };
    default:
      return state;
  }
}

export function editorStatus(state) {
  if (state.phase === "loading") return { label: "Loading", canSave: false };
  if (state.phase !== "ready") return { label: "Could not load", canSave: false };
  if (state.inflight !== null && state.inflight !== state.content && state.content === state.saved) {
    return { label: "Saving", canSave: false };
  }
  if (state.content !== state.saved) {
    if (state.inflight === state.content) return { label: "Saving", canSave: false };
    return { label: "Unsaved", canSave: state.inflight === null && !state.conflict };
  }

  if (state.conflict) return { label: "Unsaved", canSave: false };
  if (!state.exists) return { label: "No file yet", canSave: false };
  return { label: "Saved", canSave: false };
}

export function shouldSave(state) {
  return state.phase === "ready" && state.error === null && !state.conflict && state.content !== state.saved && state.inflight !== state.content;
}

export function saveFollowUp(state, written) {
  if (state.phase !== "ready" || state.inflight !== written || state.content === written) return null;
  return { text: state.content, expected: { content: written, exists: true } };
}

export function followUpJob(running, queued, text) {
  return { text, keepalive: Boolean(running && running.keepalive) || Boolean(queued && queued.keepalive) };
}

const KEEPALIVE_BYTE_LIMIT = 60_000;

export function cvSaveUsesKeepalive(requested, payload) {
  if (!requested) return false;
  return new TextEncoder().encode(JSON.stringify(payload)).length < KEEPALIVE_BYTE_LIMIT;
}

export function draftChange(state) {
  if (state.phase !== "ready") return undefined;
  return draftToStore(state);
}

export function draftFromStore(raw) {
  if (!raw || typeof raw !== "object") return null;
  const draft =  (raw);
  if (typeof draft.base !== "string" || typeof draft.content !== "string") return null;
  const parsed = { base: draft.base, content: draft.content };
  if (typeof draft.inflight === "string") parsed.inflight = draft.inflight;
  return parsed;
}

export function draftToStore(state) {
  if (state.phase !== "ready") return null;
  const inflight = typeof state.inflight === "string" && state.inflight !== state.saved ? state.inflight : null;
  if (state.content === state.saved && inflight === null && !state.conflict) return null;
  const draft = { base: state.saved, content: state.content };
  if (inflight !== null) draft.inflight = inflight;
  return draft;
}
