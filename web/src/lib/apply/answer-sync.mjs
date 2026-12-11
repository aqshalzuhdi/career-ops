

const answerOf = (item) => String(item?.answer ?? "");

const questionOf = (item) => String(item?.question ?? "");

function queueByQuestion(list) {
  
  const byText = new Map();
  for (const item of list) {
    const key = questionOf(item);
    const queue = byText.get(key);
    if (queue) queue.push(answerOf(item));
    else byText.set(key, [answerOf(item)]);
  }
  return byText;
}

export function mergeDraftedAnswers({ sent = [], current = [], incoming = [] }) {
  const asSent = queueByQuestion(sent);
  const drafted = queueByQuestion(incoming);

  return current.map((item) => {
    const key = questionOf(item);

    const wasSent = asSent.get(key)?.shift();
    const draft = drafted.get(key)?.shift();

    if (wasSent === undefined || draft === undefined) return item;

    if (answerOf(item) !== wasSent) return item;
    return { ...item, answer: draft };
  });
}

export function sameAnswers(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every(
    (item, i) => questionOf(item) === questionOf(b[i]) && answerOf(item) === answerOf(b[i]),
  );
}

export function canSaveAnswers({ loaded, busy, count }) {
  return loaded === true && busy === null && count > 0;
}
