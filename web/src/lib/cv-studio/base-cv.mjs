

const SUMMARY_HEADING = /^(professional\s+)?(summary|profile|about( me)?)$/i;
const BULLET = /^\s*[-*+]\s+(.*)$/;

export function parseBaseCv(md, cvMarkdown) {
  const { findExperienceSections, parseCompanyHeading, headingText, normalizePandocLine, toPlainText } = cvMarkdown;
  
  const entries = [];
  for (const lines of findExperienceSections(md)) {
    let current = null;
    for (const line of lines) {
      const heading = parseCompanyHeading(line) ?? (headingText(line, 3) !== null ? { company: toPlainText(headingText(line, 3)) } : null);
      if (heading) {
        current = { company: toPlainText(heading.company), bullets: [] };
        entries.push(current);
        continue;
      }
      const bullet = BULLET.exec(line);
      if (bullet && current) current.bullets.push(toPlainText(bullet[1]));
    }
  }
  return { summary: summaryOf(md, headingText, normalizePandocLine, toPlainText), entries };
}

function summaryOf(md, headingText, normalizePandocLine, toPlainText) {
  const lines = md.replace(/\r\n/g, "\n").split("\n").map(normalizePandocLine);
  const start = lines.findIndex((l) => {
    const h = headingText(l, 2);
    return h !== null && SUMMARY_HEADING.test(toPlainText(h).trim());
  });
  if (start < 0) return null;
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(line)) break;
    if (line.trim()) body.push(line.trim());
    else if (body.length) break;
  }
  return body.length ? toPlainText(body.join(" ")) : null;
}
