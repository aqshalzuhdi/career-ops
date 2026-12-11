
export function checklistHrefFor(applicationNumber) {
  const id = typeof applicationNumber === "string" || typeof applicationNumber === "number" ? String(applicationNumber).trim() : "";
  if (!/^\d+$/.test(id)) return null;
  return `/pipeline/${id}/apply`;
}
