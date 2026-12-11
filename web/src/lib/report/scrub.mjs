

const WIN_WORD = String.raw`(?:[^\\/\s"':]|'(?=[^\\/\s"':]))+`;

const WINDOWS_HOME = new RegExp(
  String.raw`\b[A-Za-z]:(?:\\+|\/+)Users(?:\\+|\/+)(?:${WIN_WORD}(?: ${WIN_WORD}){1,2}(?=[\\/"'])|${WIN_WORD})`,
  "gi",
);

const POSIX_HOME = /\/(?:Users|home)\/(?:[^/\s"'\\]|\\u[0-9A-Fa-f]{4}|\\(?![nrtbfu"\\/]))+/g;

const PREFIXED_TOKEN = new RegExp(
  "\\b(?:" +
    [
      "gh[pousr]_[A-Za-z0-9]{20,}",
      "github_pat_[A-Za-z0-9_]{20,}",
      "xox[abprs]-[A-Za-z0-9-]{10,}",
      "AKIA[0-9A-Z]{16}",
    ].join("|") +
    ")\\b",
  "g",
);

const KEYWORD = "(?:(?:access|refresh|auth|client|id|session|private|app|api)[-_]?)?(?:token|secret|key)|sk|bearer";
const KEYED_SECRET = new RegExp(String.raw`(?<![A-Za-z0-9])(${KEYWORD})([-_=:\s"']+)[A-Za-z0-9._-]{8,}`, "gi");

export function scrub(s) {
  return (s || "")
    .replace(WINDOWS_HOME, "~")
    .replace(POSIX_HOME, "~")
    .replace(PREFIXED_TOKEN, "[redacted]")
    .replace(KEYED_SECRET, "$1$2[redacted]");
}
