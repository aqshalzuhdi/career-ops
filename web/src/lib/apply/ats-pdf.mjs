import path from "node:path";

const PDF_EXT = /\.pdf$/i;
const ATS_SUFFIX = /\.ats\.pdf$/i;

export function atsPdfPath(styledPdf) {
  if (typeof styledPdf !== "string" || !styledPdf) return styledPdf;
  if (ATS_SUFFIX.test(styledPdf)) return styledPdf;
  if (!PDF_EXT.test(styledPdf)) return styledPdf;
  return styledPdf.replace(PDF_EXT, ".ats.pdf");
}

export function legacyAtsPdfPath(styledPdf) {
  if (typeof styledPdf !== "string" || !styledPdf) return styledPdf;
  if (ATS_SUFFIX.test(styledPdf)) return styledPdf;
  const dated = styledPdf.replace(/-(\d{4}-\d{2}-\d{2})(\.pdf)$/i, "-ats-$1$2");
  if (dated !== styledPdf) return dated;
  if (!PDF_EXT.test(styledPdf)) return styledPdf;
  return styledPdf.replace(PDF_EXT, "-ats.pdf");
}

export function styledCvNames(names) {
  const present = new Set(names);
  const hidden = new Set();
  for (const name of names) {
    if (ATS_SUFFIX.test(path.basename(name))) hidden.add(name);
  }
  for (const name of names) {
    if (hidden.has(name) || ATS_SUFFIX.test(path.basename(name))) continue;
    for (const siblingPath of [atsPdfPath(name), legacyAtsPdfPath(name)]) {
      const sibling = path.basename(siblingPath);
      if (sibling && sibling !== name && present.has(sibling)) hidden.add(sibling);
    }
  }
  return names.filter((name) => !hidden.has(name));
}
