

export function toAnswers(obj) {
  
  const out = {};
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  for (const [key, raw] of Object.entries(obj)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const value = typeof raw.value === "string" ? raw.value : "";
    out[key] = { value, needs_confirmation: raw.needs_confirmation === true };
  }
  return out;
}
