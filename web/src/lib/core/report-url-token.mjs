
export function unwrapReportUrlToken(token) {
  let url = String(token);
  let depth = 0;
  for (const ch of url) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
  }
  for (;;) {
    const last = url.at(-1);
    if (last === ',' || last === '.' || last === ';') url = url.slice(0, -1);
    else if (last === ')' && depth < 0) {
      url = url.slice(0, -1);
      depth++;
    } else break;
  }
  return url.replace(/^<|>$/g, '');
}
