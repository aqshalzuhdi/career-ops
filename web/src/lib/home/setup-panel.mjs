

import { PREREQS, onboardingChecklist } from "./onboarding-checklist.mjs";

export function setupPanelMode({ missing, sections, compact = false }) {
  const missingList = Array.isArray(missing) ? missing : [];
  const checklist = onboardingChecklist({
    missing: missingList,
    sections: Array.isArray(sections) ? sections : [],
    compact,
  });
  const requiredOpen = PREREQS.some((item) => missingList.includes(item.key));
  const remaining = Math.max(0, checklist.total - checklist.done);
  let mode = "checklist";
  if (remaining === 0) mode = "hidden";
  else if (!requiredOpen) mode = "link";
  return { mode, remaining, ...checklist };
}

export function setupPanelLabel(panel) {
  if (!panel || panel.mode !== "link") return "";
  const left = panel.remaining === 1 ? "1 left" : `${panel.remaining} left`;
  return `Optional profile details (${left})`;
}
