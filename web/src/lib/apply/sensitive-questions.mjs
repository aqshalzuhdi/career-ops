

export const SENSITIVE_PATTERNS = [
  {

    category: "visa",
    pattern:
      /\b(visas?|sponsorship|sponsor|immigration|work permits?|h-?1-?b|tn visa|green card|citizenship|citizen of|nationality|residency status|permanent resident)\b/i,
  },
  {

    category: "work-authorization",
    pattern:
      /(\bwork authoris|\bwork authoriz|\bemployment authoris|\bemployment authoriz|\bauthoris(?:ed|ation) to work|\bauthoriz(?:ed|ation) to work|\blegally (?:able|entitled|authoris|authoriz)|\bright to work\b|\beligib(?:le|ility) to work)/i,
  },
  {

    category: "salary",
    pattern:
      /\b(salary|salaries|compensation|remuneration|current pay|expected pay|desired pay|salary expectations?|pay expectations?|pay range|expected rate|desired rate|rate expectations?|hourly rate|day rate|equity expectations?|bonus expectations?)\b/i,
  },
  {

    category: "demographic",
    pattern:
      /\b(gender|sex|race|racial|ethnicity|ethnic|disabilit(?:y|ies)|veterans?|sexual orientation|pronouns|marital status|religion|religious|date of birth|birth ?date|your age|age range|age group|how old are you|eeoc?|equal (?:employment )?opportunity|protected (?:veteran|class)|self-?identif|reasonable accommodation|medical condition|pregnan)/i,
  },
  {

    category: "legal",
    pattern:
      /\b(criminal|convicted|convictions?|felony|felonies|misdemeanou?rs?|background check|drug (?:test|screen)|security clearance|clearance level|non-?compete|non-?disclosure|nda|terminated for cause|arrested|lawsuits?|litigation)\b/i,
  },
  {

    category: "consent",
    pattern:
      /\b(i (?:have )?read|i agree|i consent|i accept|consent to|privacy (?:notice|policy|statement)|(?<!\bin )terms\b|gdpr|data protection)\b/i,
  },
];

export function sensitiveCategory(text) {
  const s = String(text ?? "");
  if (!s.trim()) return null;
  for (const { category, pattern } of SENSITIVE_PATTERNS) {
    if (pattern.test(s)) return category;
  }
  return null;
}

export function isSensitiveQuestion(text) {
  return sensitiveCategory(text) !== null;
}
