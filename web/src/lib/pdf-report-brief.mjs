function extractSection(markdown, headingPattern, maxChars = 1400) {
  const lines = String(markdown || "").split(/\r?\n/);
  let start = -1;
  let startLevel = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{2,4})\s+(.+)$/.exec(lines[i]);
    if (!m) continue;
    if (start < 0) {
      if (headingPattern.test(m[2])) {
        start = i;
        startLevel = m[1].length;
      }
    } else if (m[1].length <= startLevel) {
      return lines.slice(start, i).join("\n").trim().slice(0, maxChars);
    }
  }
  return start >= 0 ? lines.slice(start).join("\n").trim().slice(0, maxChars) : "";
}

function extractYamlList(yamlText, key) {
  const lines = yamlText.split(/\r?\n/);
  const items = [];
  let inKey = false;
  for (const line of lines) {
    const keyMatch = new RegExp(`^\\s*${key}\\s*:\\s*(.*)$`).exec(line);
    if (keyMatch) {
      const rest = keyMatch[1].trim();
      if (rest.startsWith("[") && rest.endsWith("]")) {
        return rest
          .slice(1, -1)
          .split(",")
          .map((s) => s.trim().replace(/^['"]|['"]$/g, ""))
          .filter(Boolean);
      }
      if (rest && rest !== "[]" && rest !== "null" && rest !== "~") {
        items.push(rest.replace(/^['"]|['"]$/g, ""));
      }
      inKey = true;
      continue;
    }
    if (inKey) {
      const bulletMatch = /^\s*-\s+(.+)$/.exec(line);
      if (bulletMatch) {
        items.push(bulletMatch[1].trim().replace(/^['"]|['"]$/g, ""));
      } else if (/^\s*\S+:/.test(line)) {
        break;
      }
    }
  }
  return items.filter(Boolean);
}

export function extractReportTailoringBrief(reportMarkdown) {
  const raw = String(reportMarkdown || "").trim();
  if (!raw) return "";

  const parts = [];
  const machine = extractSection(raw, /machine\s+summary/i, 2500);
  const yamlMatch = /```(?:ya?ml)?\s*([\s\S]*?)```/i.exec(machine || raw);
  if (yamlMatch) {
    const yaml = yamlMatch[1];
    const strengths = extractYamlList(yaml, "top_strengths");
    const softGaps = extractYamlList(yaml, "soft_gaps");
    const hardStops = extractYamlList(yaml, "hard_stops");
    if (strengths.length) parts.push(`Top strengths to emphasize:\n- ${strengths.join("\n- ")}`);
    if (softGaps.length) parts.push(`Soft gaps (address honestly only where backed by existing CV facts; never fabricate):\n- ${softGaps.join("\n- ")}`);
    if (hardStops.length) parts.push(`Hard stops (never claim as possessed skills or qualifications):\n- ${hardStops.join("\n- ")}`);
  }

  const keywordCoverage = extractSection(raw, /keyword\s+coverage|missing\s+keywords/i, 1200);
  if (keywordCoverage) parts.push(`Keyword coverage:\n${keywordCoverage}`);

  const gapsSection = extractSection(raw, /gaps|match\s+with\s+cv|block\s*b/i, 1400);
  if (gapsSection) parts.push(`CV match & gaps excerpt:\n${gapsSection}`);

  const customPlan = extractSection(raw, /customization\s+plan|block\s*e|recommendations|tailoring/i, 1400);
  if (customPlan) parts.push(`Customization plan & recommendations:\n${customPlan}`);

  if (!parts.length) return "";
  return [
    "--- EVALUATION GAPS & TAILORING GUIDANCE ---",
    "Prioritize verified strengths and real matching keywords from the candidate's CV. Reframe bullets using the customization plan below. NEVER invent missing skills, tools, employers, degrees, or hard-stop qualifications.",
    "",
    parts.join("\n\n"),
  ].join("\n").slice(0, 4800);
}
