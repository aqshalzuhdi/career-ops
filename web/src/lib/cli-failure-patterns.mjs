

export const RATE_LIMIT_RE = /(?<![\w-])429(?![\w-])|rate limit|too many requests/i;

export const SIGN_IN_REQUEST_RE = /please (?:log ?in|sign[ -]?in)/i;

export const AUTH_FAILURE_RE = /\bauthentication\s+failed\b|\bnot\s+authenticated\b|\bunauthenticated\b|\bunauthorized\b/i;

export const KEY_STATUS_RE = /\b(?:succeed(?:ed)?|success(?:ful(?:ly)?)?|loaded|configured)\b/i;

export const KEY_FAILURE_RE = /(?:invalid|missing|expired|rejected|revoked|denied)\s+(?:\w+\s+){0,3}(?:credentials?|api[ -]?key)|(?:not|no)\s+(?:valid\s+)?(?:credentials?|api[ -]?key)|(?:credentials?|api[ -]?key)\s+(?:(?:is|was|has|have|had)\s+)?(?:invalid|missing|expired|rejected|revoked|denied|not\b)/i;

export const NOT_CONFIGURED_RE = /\bno\s+(?:cli|api[ -]?key|credentials?)\s+configured\b|\b(?:cli|api[ -]?key|credentials?)\s+not\s+configured\b/i;

export const CLAUDE_CODE_TIP = " (career-ops is best on Claude Code.)";
