

import fs from 'node:fs';
import path from 'node:path';

export function hasToken(filenameLower, token) {
  if (!token) return false;
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
  return re.test(filenameLower);
}

export function isOverflowDraft(filenameLower) {
  return /\.overflow(-\d+)?\.pdf$/.test(filenameLower);
}

const STANDARD_NAME = /^\d{3,}-(.+)-\d{4}-\d{2}-\d{2}(?:-(?:ats|canva))?\.[a-z0-9]+$/;

export function interiorKinds(head) {
  return String(head).split('-').slice(1, -1).filter((part) => part === 'cv' || part === 'cover');
}

export function standardKind(filenameLower, slug) {
  const m = STANDARD_NAME.exec(filenameLower);
  if (!m) return null;
  const head = m[1];
  const kinds = interiorKinds(head);
  if (kinds.length !== 1) return null;
  if (slug) {
    const prefix = `${slug}-`;
    if (!head.startsWith(prefix)) return null;
    if (head.slice(prefix.length).split('-')[0] !== kinds[0]) return null;
  }
  return kinds[0];
}

export function namesOtherReport(filenameLower, reportNumber) {
  if (reportNumber == null || !/^\d+$/.test(String(reportNumber).trim())) return false;
  if (!STANDARD_NAME.test(filenameLower)) return false;
  const own = filenameLower.match(/^(\d+)-/)[1];
  const strip = (v) => String(v).trim().replace(/^0+(?=\d)/, '');
  return strip(own) !== strip(reportNumber);
}

export function isStandardName(filenameLower) {
  return STANDARD_NAME.test(filenameLower);
}

export function matchesCompanyKeys(matcher, filenameLower, keys) {
  const [folded, ...legacy] = keys;
  if (matcher(filenameLower, folded)) return true;
  if (isStandardName(filenameLower)) return false;
  return legacy.some((key) => matcher(filenameLower, key));
}

export function matchesTailoredCv(filenameLower, slug) {
  if (isOverflowDraft(filenameLower)) return false;
  if (isStandardName(filenameLower)) return standardKind(filenameLower, slug) === 'cv';
  if (!filenameLower.startsWith('cv-')) return false;
  return hasToken(filenameLower, slug);
}

export function matchesTailoredCover(filenameLower, slug) {
  if (filenameLower.startsWith('cv-')) return false;
  if (isOverflowDraft(filenameLower)) return false;

  if (/\.ats\.pdf$/.test(filenameLower)) return false;
  if (isStandardName(filenameLower)) return standardKind(filenameLower, slug) === 'cover';
  if (!hasToken(filenameLower, 'cover')) return false;
  return hasToken(filenameLower, slug);
}

export function sortNewestFirst(dir, files) {
  return files
    .map((f) => {
      try {
        return { f, mtime: statMtime(dir, f) };
      } catch {
        return null;
      }
    })
    .filter((entry) => entry !== null)
    .sort((a, b) => b.mtime - a.mtime)
    .map((entry) => entry.f);
}

function statMtime(dir, f) {
  const stat = fs.statSync(path.join(dir, f));

  if (!stat.isFile()) throw new Error(`${f} is not a file`);
  return stat.mtimeMs;
}
