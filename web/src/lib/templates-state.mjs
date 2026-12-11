

export function latestOnly() {
  let current = 0;
  const guard = () => {
    const mine = ++current;
    return () => mine === current;
  };
  guard.stop = () => {
    current++;
  };
  return guard;
}

export function pendingAfterReload(pending, templates) {
  return pending && templates.some((t) => t.name === pending.name) ? pending : null;
}

export function editingAfterReload(editing, templates) {
  return editing && templates.some((t) => t.name === editing) ? editing : null;
}

export async function settleChoice(save, { applied, reload, failed }) {
  let outcome;
  try {
    outcome = await save();
  } catch {
    failed("Could not save.");
    return;
  }
  if (!outcome.ok) {
    failed(outcome.error || "Could not save.");
    return;
  }
  applied();
  reload();
}

export function loadFailureView(listIsCurrent, hasList) {
  return listIsCurrent && hasList ? "alongside" : "replace";
}

export function editLocks(editing, name) {
  const open = editing !== null;
  const own = open && editing === name;
  return { edit: open && !own, rename: own, remove: own };
}
