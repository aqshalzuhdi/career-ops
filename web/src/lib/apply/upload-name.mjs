

import fs from 'node:fs';

export function fileWords(s, { recaseCaps = false } = {}) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/(\p{Script=Latin})[\u0300-\u036f]+/gu, '$1')
    .normalize('NFC')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => (recaseCaps && w.length >= 2 && /\p{Lu}/u.test(w) && !/\p{Ll}/u.test(w)
      ? w[0] + w.slice(1).toLowerCase()
      : w))
    .join('-');
}

export function shortRole(role) {
  const withoutCompany = String(role ?? '').split(/\s+@\s+|\s+at\s+(?=[A-Z])/)[0];
  return withoutCompany.replace(/\s*\([^()]*\)/g, '').split(/\s*(?:,|\(|\s[-–-|·•]\s)/)[0].trim();
}

export function cvUploadName({ fullName, role } = {}) {
  return [fileWords(fullName ?? '', { recaseCaps: true }), fileWords(shortRole(role ?? '')), 'CV'].filter(Boolean).join('-') + '.pdf';
}

export function cvUploadFile(cvPath, uploadName) {
  if (!uploadName) return cvPath;
  return { name: uploadName, mimeType: 'application/pdf', buffer: fs.readFileSync(cvPath) };
}
