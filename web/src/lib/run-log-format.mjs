

export const MAX_RUN_OUTPUT_CHARS = 100_000;

export function oneLine(value) {
  const text = typeof value === "string" ? value : value == null ? "" : String(value);
  return text.replace(/[\r\n\u2028\u2029]+/g, " ").trim();
}

export function boundedOutput(value) {
  const text = typeof value === "string" ? value : "";
  if (text.length <= MAX_RUN_OUTPUT_CHARS) return text;
  return `[earlier output truncated]\n${text.slice(-MAX_RUN_OUTPUT_CHARS)}`;
}
