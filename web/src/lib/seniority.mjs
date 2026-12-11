

export const SENIORITY_ORDER =  (["lead", "staff", "senior", "mid", "junior", "intern"]);

export const SENIORITY_PATTERNS = [
  ["lead", /\b(head|vp|vice president|director|chief|manager|mgr|lead)\b/],
  ["staff", /\b(staff|principal|distinguished|fellow|architect)\b/],
  ["senior", /\b(senior|sr\.?|snr)\b/],
  ["junior", /\b(junior|jr\.?|entry|graduate|associate)\b/],
  ["intern", /\b(intern|internship|working student|apprentice)\b/],
  ["mid", /\b(mid|intermediate)\b/],
];

export function explicitSeniority(phrase) {
  const t = ` ${String(phrase).toLowerCase()} `;
  for (const [level, re] of SENIORITY_PATTERNS) if (re.test(t)) return level;
  return null;
}
