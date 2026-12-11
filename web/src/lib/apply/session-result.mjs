

export function sessionFollowUp(body) {
  if (!body || typeof body !== "object" || body.unsupported !== true) return { kind: "continue" };
  const record =  (body);
  return {
    kind: "unsupported",
    message: typeof record.message === "string" ? record.message : "",
    postingUrl: typeof record.postingUrl === "string" ? record.postingUrl : "",
    checklistHref: typeof record.checklistHref === "string" ? record.checklistHref : "",
  };
}
