

export const MAX_QUESTIONS = 40;
export const MAX_QUESTION_CHARS = 2000;
export const MAX_ANSWER_CHARS = 20000;

export const MAX_ANSWERS_BODY_BYTES = MAX_QUESTIONS * (MAX_QUESTION_CHARS + MAX_ANSWER_CHARS) * 6 + 64 * 1024;

export function splitQuestions(text) {
  const raw = String(text ?? "").replace(/\r\n/g, "\n").trim();
  if (!raw) return [];
  const parts = raw.includes("\n\n") ? raw.split(/\n{2,}/) : raw.split("\n");
  return parts
    .map((p) => p.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export function wordCapFrom(text) {
  const s = String(text ?? "");
  const hit =
    s.match(/(?:under|below|max(?:imum)?(?:\s+of)?|no more than|fewer than|less than|within)\s+(\d{2,4})\s*words/i) ||
    s.match(/(\d{2,4})\s*words\s*(?:or\s*(?:fewer|less)|max(?:imum)?)/i);
  const n = hit ? Number.parseInt(hit[1], 10) : NaN;
  return Number.isFinite(n) && n > 0 && n <= 5000 ? n : undefined;
}

export function sanitizeQuestions(raw) {
  if (!Array.isArray(raw)) return [];
  
  const out = [];
  for (const item of raw.slice(0, MAX_QUESTIONS)) {
    const rec = item && typeof item === "object" ?  (item) : {};
    const question = String(rec.question ?? "").trim().slice(0, MAX_QUESTION_CHARS);
    if (!question) continue;
    const answer = String(rec.answer ?? "").slice(0, MAX_ANSWER_CHARS);
    const maxWords = wordCapFrom(question);
    out.push(maxWords === undefined ? { question, answer } : { question, answer, maxWords });
  }
  return out;
}
