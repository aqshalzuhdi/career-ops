
export function sentRateLabel(rate) {
  if (rate == null || !Number.isFinite(Number(rate))) return "-";
  return `${Math.round(Number(rate))}% of sent`;
}

export function sentRateTitle(rate) {
  if (rate == null || !Number.isFinite(Number(rate))) return undefined;
  return `${Math.round(Number(rate))}% of the applications sent from this group advanced`;
}
