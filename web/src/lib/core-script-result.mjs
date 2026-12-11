

const CLIENT_ERROR_CODES = new Set(["usage", "no-pdf-column", "USAGE", "INVALID_DATE", "NOT_APPLIED"]);

const EXIT_TO_HTTP = { 2: 404, 3: 409, 4: 503 };

export function coreScriptHttp({ code, parsed, fallback }) {
  if (code === 0) return { status: 200, body: parsed ?? { ok: true } };
  const error = typeof parsed?.error === "string" ? parsed.error : fallback;
  const cliCode = typeof parsed?.code === "string" ? parsed.code : null;
  if (code === 1 && typeof parsed?.error === "string" && cliCode && CLIENT_ERROR_CODES.has(cliCode)) {
    return { status: 400, body: { error, code: cliCode } };
  }
  return { status: EXIT_TO_HTTP[code] ?? 500, body: { error, code: cliCode } };
}
