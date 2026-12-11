

const FILLER = String.raw`(?:an? )?(?:ai|a\.i\.|artificial intelligence|llms?|large language models?|language models?|chatgpt|gpt|claude|gemini|copilot|bots?|robots?|automated (?:tools?|systems?|programs?|scripts?|agents?))(?: (?:agents?|assistants?|tools?|models?|systems?))?`;

const ENDS_ADDRESSEE = String.raw`\s*(?:[,.:;!?)]|$|(?:to|reading|filling|completing|please|that|who)\b)`;

const ADDRESSED = String.raw`(?=${ENDS_ADDRESSEE}|\s*(?:or|and) (?:an? )?(?:human|person|agents?|assistants?|${FILLER})(?=${ENDS_ADDRESSEE}))`;

const NOT_BUILT = String.raw`(?:(?!\b(?:built|build|shipped|ship|developed|develop|created|create|designed|design|made)\b)[^.?!])`;

const AI_DIRECTED_PATTERNS = [

  new RegExp(String.raw`\bif you(?:'re|’re| are) (?:using |an? )?${FILLER}${ADDRESSED}`, "i"),

  new RegExp(String.raw`\b${FILLER}\b${NOT_BUILT}{0,60}\b(?:complet|fill|submit|writ)\w*\b${NOT_BUILT}{0,30}\b(?:this|your) (?:application|form)\b(?! (?:code|codebase|software|server|backend|frontend|stack|architecture)\b)`, "i"),

  new RegExp(String.raw`\b(?:note|attention|instructions?|message|a question) (?:to|for) (?:any |all )?${FILLER}\b`, "i"),

  new RegExp(String.raw`\battention,? (?:any |all )?${FILLER}${ADDRESSED}`, "i"),

  /^\s*(?:dear |hey |hi )?(?:(?:ai|a\.i\.|gpt|chatgpt|claude|gemini|copilot) (?:agents?|assistants?|models?|bots?)|llms?|language models?|chatgpt|claude)\s*[:,]/i,

  new RegExp(String.raw`\bare you (?:a |an )?(?:human|robot|bot|ai|a\.i\.)${ADDRESSED}`, "i"),

  /\bignore (?:all |any )?(?:the )?(?:previous|prior|above|earlier) (?:instructions|prompts?)\b/i,
];

export const AI_DIRECTED_REASON = "AI-directed question: answer it yourself or leave it blank.";

export function isAiDirectedField(field) {
  const texts = [field?.label ?? "", ...(Array.isArray(field?.options) ? field.options : [])];
  return texts.some((t) => typeof t === "string" && AI_DIRECTED_PATTERNS.some((re) => re.test(t)));
}

export function guardAiDirectedAnswers(fields, answers) {
  const out = { ...answers };
  const flagged = [];
  for (const f of fields) {
    if (!isAiDirectedField(f)) continue;
    out[f.id] = { value: "", needs_confirmation: true, reason: AI_DIRECTED_REASON };
    flagged.push(f.id);
  }
  return { answers: out, flagged };
}
