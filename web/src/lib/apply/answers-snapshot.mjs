

const asList = (value) => (Array.isArray(value) ? value : []);

export function mayReplaceSection({ readable, present }) {
  return readable === true || present !== true;
}

export function resolveState(requested, stored) {
  if (requested === "submitted" || requested === "filled") return requested;
  return stored === "submitted" ? "submitted" : "filled";
}

export function buildSavePayload({ stored = {}, questions = [], state }) {
  return {
    state: resolveState(state, stored.state),

    freeText: questions.map((q) => ({ question: q.question, answer: q.answer ?? "" })),
    selections: asList(stored.selections),
    fieldValues: asList(stored.fieldValues),
    files: asList(stored.files),
  };
}

export async function buildSaveFromCurrent({ readCurrent, questions = [], state }) {
  const current = await readCurrent();
  if (!mayReplaceSection(current)) return { conflict: true, payload: null };
  return {
    conflict: false,
    payload: buildSavePayload({
      stored: {
        state: current.state,
        selections: current.rest.selections,
        fieldValues: current.rest.fieldValues,
        files: current.rest.files,
      },
      questions,
      state,
    }),
  };
}
