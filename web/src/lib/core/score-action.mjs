

export const SCORE_MIN = 0;
export const SCORE_MAX = 5;

export const SCORE_BANDS = Object.freeze([
  Object.freeze({ id: 'strong_apply', label: 'Strong apply', min: 4.5, decision: 'Apply' }),
  Object.freeze({ id: 'apply', label: 'Apply', min: 4.0, decision: 'Apply' }),
  Object.freeze({ id: 'maybe', label: 'Maybe', min: 3.0, decision: 'Consider' }),
  Object.freeze({ id: 'skip', label: 'Skip', min: SCORE_MIN, decision: 'Skip' }),
]);

const bandById = (id) => {
  const found = SCORE_BANDS.find((band) => band.id === id);
  if (!found) throw new Error(`unknown score band ${id}`);
  return found;
};

export const APPLY_MIN = bandById('apply').min;

export const STRONG_APPLY_MIN = bandById('strong_apply').min;

export const MAYBE_MIN = bandById('maybe').min;

export const TRIAGE_PASS_MIN = 3.5;

export const PDF_GATE_DEFAULT = MAYBE_MIN;

function finiteScore(score) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  return score;
}

export function bandForScore(score) {
  const n = finiteScore(score);
  if (n === null || n < SCORE_MIN || n > SCORE_MAX) return null;
  for (const band of SCORE_BANDS) {
    if (n >= band.min) return band;
  }
  return null;
}

export function recommendationFor(score, { hardStop = false, suspicious = false } = {}) {
  const band = bandForScore(score);
  if (!band) return null;
  if (hardStop) return 'Skip';
  if (suspicious) return 'Research first';
  return band.decision;
}

export function triageVerdict(score, passMin = TRIAGE_PASS_MIN) {
  const n = finiteScore(score);
  if (n === null || n < SCORE_MIN || n > SCORE_MAX) return null;
  const override = passMin === null || passMin === '' ? TRIAGE_PASS_MIN : passMin;
  const line = Number.isFinite(Number(override)) ? Number(override) : TRIAGE_PASS_MIN;
  if (n >= line) return 'PASS';
  if (n >= MAYBE_MIN) return 'MARGINAL';
  return 'FAIL';
}

export function pdfGateAllows(score, threshold = PDF_GATE_DEFAULT) {
  const n = finiteScore(score);
  const line = Number(threshold === null || threshold === '' ? PDF_GATE_DEFAULT : threshold);
  if (n === null || !Number.isFinite(line)) return false;
  return n >= line;
}
