

import { sanitizeQuestions } from "./questions.mjs";

export const ANSWERS_SECTION_HEADING = /^## Application Answers\s*$/m;

const EMPTY_REST = { selections: [], fieldValues: [], files: [] };

function asQuestions(raw) {
  return sanitizeQuestions(raw).map((q) => ({ ...q, answer: q.answer ?? "" }));
}

export function readAnswersSection(mod, text) {
  const blank = { present: false, readable: true, date: "", state: "", freeText: [], rest: EMPTY_REST };

  if (!mod?.parseApplicationAnswersSection) {
    return { ...blank, readable: false, present: ANSWERS_SECTION_HEADING.test(text) };
  }

  try {
    const parsed = mod.parseApplicationAnswersSection(text);
    if (parsed) {

      let readable = true;
      try {
        mod.parseApplicationAnswersSection(text, { strict: true });
      } catch {
        readable = false;
      }
      return {
        present: true,
        readable,
        date: String(parsed.date ?? ""),
        state: String(parsed.state ?? ""),
        freeText: asQuestions(parsed.freeText),
        source: "saved",
        rest: {
          selections: Array.isArray(parsed.selections) ? parsed.selections : [],
          fieldValues: Array.isArray(parsed.fieldValues) ? parsed.fieldValues : [],
          files: Array.isArray(parsed.files) ? parsed.files : [],
        },
      };
    }

    const draft = mod.parseDraftAnswersBlockH?.(text);
    const seeded = asQuestions(draft?.freeText);
    if (seeded.length > 0) {
      return { ...blank, freeText: seeded, source: "block-h" };
    }

    return blank;
  } catch {
    return { ...blank, readable: false, present: ANSWERS_SECTION_HEADING.test(text) };
  }
}
