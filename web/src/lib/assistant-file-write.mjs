

export async function postAssistantWrite(url, body, fetchFn = fetch) {
  let response;
  try {
    response = await fetchFn(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    return "the request failed";
  }
  const data = await response.json().catch(() => null);
  if (response.ok && data?.ok === true) return null;
  return typeof data?.error === "string" && data.error.trim() ? data.error : `HTTP ${response.status}`;
}
