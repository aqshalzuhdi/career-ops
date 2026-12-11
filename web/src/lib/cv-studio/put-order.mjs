

const MAX_TABS = 500;

export function shouldSendEdits(saved, current, inflight, keepalive, uncertain = false) {
  if (current === saved) {
    if (uncertain) return typeof inflight !== "string" || keepalive === true;
    return keepalive === true && typeof inflight === "string" && inflight !== current;
  }
  if (current === inflight && keepalive !== true) return false;
  return true;
}

export function inflightEdits(saving, posting, current) {
  if (typeof posting === "string" && posting !== current) return posting;
  if (typeof saving === "string" && saving !== current) return saving;
  if (typeof saving === "string") return saving;
  if (typeof posting === "string") return posting;
  return null;
}

export function postWroteEdits(status, superseded, error) {
  if (superseded === true) return false;
  if (status === 200) return true;
  if (status !== 422) return false;
  return error !== "unreadable-layout";
}

export function shouldPutAfterPost(wrote, sent, current) {
  if (wrote === true) return current !== sent;
  return true;
}

export function editSaveStatus(saved, current, saving, posting, uncertain = false, rejected = false) {
  const inflight = inflightEdits(saving, posting, current);
  if (inflight === current || (current === saved && inflight !== null)) return "Saving";
  if (current !== saved || uncertain) return "Unsaved";
  if (rejected) return "Not in the PDF";
  return "Saved";
}

export function ownsStatus(epoch, current) {
  return epoch === current;
}

export function withPdfExport(edits, stored, next) {
  const flag = next === undefined ? stored : next;
  if (flag && flag.ok === false && typeof flag.error === "string" && flag.error.length > 0) {
    return { ...edits, pdfExport: { ok: false, error: flag.error } };
  }
  if (edits && Object.hasOwn(edits, "pdfExport")) {
    const { pdfExport: _dropped, ...rest } = edits;
    return rest;
  }
  return edits;
}

export function createPutOrder() {
  
  const last = new Map();
  return {
    
    accept(key, tab, rev) {
      if (typeof tab !== "string" || tab.length === 0 || tab.length > 64 || !Number.isSafeInteger(rev)) return true;
      const id = `${key}\n${tab}`;
      const prev = last.get(id);
      if (prev !== undefined &&  (rev) <= prev) return false;
      last.delete(id);
      last.set(id,  (rev));
      if (last.size > MAX_TABS) last.delete(last.keys().next().value);
      return true;
    },
  };
}
