
import { COVER_TONES } from "./cover-tones.mjs";

export const COVER_QUESTIONS = Object.freeze([
  Object.freeze({ step: "A", name: "why", label: "Why this role or company?", hint: "One or two angles: scale, mission, stage, or what you would learn." }),
  Object.freeze({ step: "B", name: "problem", label: "What problem would you solve for them?", hint: "The research step checks this against what the company says publicly." }),
  Object.freeze({ step: "C", name: "approach", label: "How would you approach it on day one?", hint: "One or two sentences. This is the most specific part of the letter." }),
]);

export function storedCoverBrief(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const record =  (value);
  const answer = (key) => (typeof record[key] === "string" ? record[key] : "");
  const tone = typeof record.tone === "string" && Object.hasOwn(COVER_TONES, record.tone)
    ?  (record.tone)
    : null;
  const brief = { why: answer("why"), problem: answer("problem"), approach: answer("approach"), tone };
  return COVER_QUESTIONS.some((q) => brief[q.name].trim()) ? brief : null;
}

export function coverAnswersText(brief) {
  const blocks = COVER_QUESTIONS.map((q) => `${q.step}. ${q.label}\n${brief[q.name].trim() || "(no answer)"}`);
  if (brief.tone) blocks.push(`D. Tone\n${COVER_TONES[brief.tone]}`);
  return blocks.join("\n\n");
}
