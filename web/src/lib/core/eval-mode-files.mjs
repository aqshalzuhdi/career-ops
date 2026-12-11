
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

export const BASE_MODES_DIR = 'modes';
export const CANONICAL_SHARED_FILE = 'modes/_shared.md';
export const CANONICAL_EVAL_MODE_FILE = 'modes/oferta.md';

export const MARKET_CONTEXT_MARK = '\n\n--- MARKET CONTEXT (canonical scoring rules still apply) ---\n';

const MODES_DIR_RE = /^modes(?:\/[A-Za-z0-9_-]+)?$/;

const EVAL_MODE_TITLE_RE = /(?<![\p{L}\p{N}])A[-\u2010-\u2015][F-H](?![\p{L}\p{N}])/u;

function normalizeModesDir(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const normalized = posix.normalize(value.trim().replaceAll('\\', '/')).replace(/\/+$/, '');
  return MODES_DIR_RE.test(normalized) ? normalized : null;
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function evaluationModeNames(codeRoot, dir) {
  let names;
  try {
    names = readdirSync(join(codeRoot, dir));
  } catch {
    return [];
  }
  return names.sort().filter((name) => {
    if (!name.endsWith('.md') || name.startsWith('_') || name === 'README.md') return false;
    try {
      const title = readFileSync(join(codeRoot, dir, name), 'utf8').replace(/^\uFEFF/, '').split('\n', 1)[0];
      return EVAL_MODE_TITLE_RE.test(title);
    } catch {
      return false;
    }
  });
}

function resolveMarket(codeRoot, value) {
  const dir = normalizeModesDir(value);
  if (dir === null) return { warning: `modes_dir ${JSON.stringify(value)} is not "modes" or a directory directly under modes/; skipping` };
  if (dir === BASE_MODES_DIR) return { dir, evalModeFile: CANONICAL_EVAL_MODE_FILE };
  if (!existsSync(join(codeRoot, dir))) return { warning: `modes_dir "${dir}" not found; skipping` };
  if (!isFile(join(codeRoot, dir, '_shared.md'))) return { warning: `modes_dir "${dir}" has no _shared.md, so it is not a market set; skipping` };
  const names = evaluationModeNames(codeRoot, dir);
  if (names.length !== 1) {
    return { warning: `modes_dir "${dir}" has ${names.length ? `${names.length} evaluation modes (${names.join(', ')})` : 'no evaluation mode'}; expected exactly one; skipping` };
  }
  return { dir, evalModeFile: `${dir}/${names[0]}` };
}

export function resolveEvalModeFiles(codeRoot, modesDir) {
  const declared = modesDir === undefined || modesDir === null || modesDir === '' ? [] : Array.isArray(modesDir) ? modesDir : [modesDir];
  const warnings = [];
  const resolved = declared.map((value) => {
    const market = resolveMarket(codeRoot, value);
    if ('warning' in market) warnings.push(market.warning);
    return 'warning' in market ? null : market;
  });
  const [primary, ...rest] = resolved;
  const head = primary ?? { dir: BASE_MODES_DIR, evalModeFile: CANONICAL_EVAL_MODE_FILE };
  const markets = [head.dir];
  for (const market of rest) {
    if (market && !markets.includes(market.dir)) markets.push(market.dir);
  }
  const layers = markets.filter((dir) => dir !== BASE_MODES_DIR);
  return {
    markets,
    evalModeFile: head.evalModeFile,
    sharedFiles: [CANONICAL_SHARED_FILE, ...layers.map((dir) => `${dir}/_shared.md`)],
    evaluationFiles: head.evalModeFile === CANONICAL_EVAL_MODE_FILE
      ? [CANONICAL_EVAL_MODE_FILE]
      : [CANONICAL_EVAL_MODE_FILE, head.evalModeFile],
    warnings,
  };
}

export function assembleEvalModeText(files, readText) {
  const layered = (paths) => paths
    .map((rel, i) => (i === 0 ? readText(rel) : `${MARKET_CONTEXT_MARK}[${rel}]\n${readText(rel)}`))
    .join('');
  return { sharedContent: layered(files.sharedFiles), evaluationContent: layered(files.evaluationFiles) };
}

export function describeEvalModeFiles(files) {
  return `${files.sharedFiles.join(', ')} | ${files.evaluationFiles.join(', ')}`;
}
