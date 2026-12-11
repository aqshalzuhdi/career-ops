
export function scannerArgs({ ats, json, sinceDays, limitPerAts }) {
  const args = [
    "--dry-run",
    "--since",
    String(Math.max(1, sinceDays || 7)),
    "--ats",
    ats.join(","),
    "--limit",
    String(Math.max(1, limitPerAts || 150)),
    "--shuffle",
  ];
  if (json) args.push("--json");
  return args;
}
