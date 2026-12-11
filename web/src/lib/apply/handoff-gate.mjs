
import { isResumeLabel } from "./resume-label.mjs";

const EEO_OR_STATUS =
  /\b(citizen|citizenship|nationality|gender|race|racial|ethnicity|ethnic|disability|disabled|veteran|permanent basis|permanent resident)\b/i;
const SALARY_HISTORY =
  /\b(salary history|compensation history|(?:current|previous|prior|last) (?:salary|compensation|pay))\b/i;
const SPONSORSHIP = /\b(sponsor|sponsorship|visa)\b/i;
const AUTHORIZATION =
  /\b(work authori[sz]ation|authori[sz]ed to work|legally authori[sz]ed|eligible to work)\b/i;
const COMPENSATION =
  /\b(salary|compensation|desired pay|pay expectation|expected pay|wage expectation)\b/i;

export function screeningKind(label) {
  const text = label || "";
  if (EEO_OR_STATUS.test(text) || SALARY_HISTORY.test(text)) return null;
  if (SPONSORSHIP.test(text)) return "sponsorship";
  if (AUTHORIZATION.test(text)) return "authorization";
  if (COMPENSATION.test(text)) return "compensation";
  return null;
}

const SCREENING_LEAD = {
  sponsorship: "Required sponsorship question is still empty",
  authorization: "Required work authorization question is still empty",
  compensation: "Required compensation question is still empty",
};

function screeningMessage(kind, label) {
  return `${SCREENING_LEAD[kind]} (${label}). Fill it on this page before the employer form opens.`;
}

function resumeMessage(label, cvAttached) {
  if (!cvAttached) {
    return `No tailored CV was resolved for ${label}, so nothing will be attached. Open the report in another tab and choose Generate tailored CV, then retry filling here. The employer form stays on this page until a file is attached.`;
  }
  return `The tailored CV did not attach to ${label}. The employer form stays on this page until that file is on the form.`;
}

export function resumeFieldNotice({ label, cvAttached = false } = {}) {
  if (!isResumeLabel(label)) {
    return { claim: false, text: "Attach this file yourself on the real form at the handoff." };
  }
  if (cvAttached) {
    return {
      claim: true,
      text: "Your tailored CV (PDF) will be attached automatically. You can swap it on the real form.",
    };
  }
  return { claim: false, text: "No tailored CV was resolved, so this file will not be attached." };
}

function blank(value) {
  return value == null || String(value).trim() === "";
}

export function handoffDecision({
  fields = [],
  answers = {},
  cvAttached = false,
  steps = [],
  unmetLabels = [],
  blankAnswersBlock = true,
} = {}) {

  const unmet = new Set(unmetLabels.filter((label) => typeof label === "string" && label));
  
  const gaps = [];

  for (const field of fields) {
    const label = field.label || "this field";
    const kind = screeningKind(field.label);
    if (field.required && kind) {
      const missingAnswer = blankAnswersBlock && blank(answers[field.id]);
      const missedOnForm = unmet.has(field.label || "");
      if (missingAnswer || missedOnForm) {
        gaps.push({
          level: "warn",
          code: "screening-empty",
          field: label,
          message: screeningMessage(kind, label),
        });
      }
    }

    if (field.type === "file" && isResumeLabel(field.label)) {
      const step = steps.find((item) => item.fieldId === field.id);
      const attached = !!cvAttached && step?.ok === true && !unmet.has(field.label || "");
      const claimed = !!cvAttached;
      const mustHaveFile = claimed || field.required === true;
      if (mustHaveFile && !attached) {
        gaps.push({
          level: "warn",
          code: "resume-missing",
          field: label,
          message: resumeMessage(label, !!cvAttached),
        });
      }
    }
  }

  return { handoff: gaps.length === 0, gaps };
}

const HANDOFF_GAP = new Set(["screening-empty", "resume-missing"]);

export function gapHoldsEditor(gap) {
  return !!gap && HANDOFF_GAP.has(gap.code);
}

export function withoutHandoffGaps(issues) {
  const list = Array.isArray(issues) ? issues : [];
  return list.filter((issue) => !HANDOFF_GAP.has(issue && issue.code));
}

export function mergeIssues(previous, incoming) {
  const prev = Array.isArray(previous) ? previous : [];
  const next = Array.isArray(incoming) ? incoming : [];
  const seenMessages = new Set(prev.map((issue) => issue && issue.message));
  const added = [];
  let hasAiFilled = prev.some((issue) => issue && issue.code === "ai-filled");
  for (const issue of next) {
    if (!issue || !issue.message) continue;
    if (seenMessages.has(issue.message)) continue;
    if (issue.code === "ai-filled" && hasAiFilled) continue;
    added.push(issue);
    seenMessages.add(issue.message);
    if (issue.code === "ai-filled") hasAiFilled = true;
  }
  return [...prev, ...added];
}

export function replaceRequiredEmpty(previous, verified) {
  const kept = (Array.isArray(previous) ? previous : []).filter((issue) => !issue || issue.code !== "required-empty");
  const fresh = Array.isArray(verified) ? verified : [];
  const seen = new Set(kept.map((issue) => issue && issue.message));
  return [...kept, ...fresh.filter((issue) => issue && !seen.has(issue.message))];
}

export function issuesAfterFill(previous, incoming) {
  return replaceRequiredEmpty(withoutHandoffGaps(previous), incoming);
}

export function issuesAfterAgent(previous, { gaps, note } = {}) {
  const next = mergeIssues(withoutHandoffGaps(previous), gaps);
  if (!note) return next;
  return mergeIssues(next, [{ level: "info", code: "ai-filled", message: note }]);
}

export function answersByFieldId(fields, labeled = []) {
  
  const answers = {};
  for (const field of fields) {
    if (!field.id) continue;
    const hit = labeled.find((item) => item && item.id === field.id)
      ?? labeled.find((item) => item && !item.id && item.label && item.label === field.label);
    if (hit && hit.value != null) answers[field.id] = String(hit.value);
  }
  return answers;
}

function fieldLabel(field) {
  return String(field?.label || "").replace(/\s+/g, " ").trim();
}

function uniqueNativeNames(fields) {
  
  const counts = new Map();
  for (const field of fields) {
    const name = field?.nativeName || "";
    if (!name) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count === 1).map(([name]) => name));
}

function stableKey(field, uniqueNames) {
  if (field?.nativeId) return `id:${field.nativeId}`;
  const name = field?.nativeName || "";
  if (name && uniqueNames.has(name)) return `name:${name}`;
  return "";
}

function sameFieldList(before, after) {
  if (before.length !== after.length) return false;
  const labels = before.map((field) => fieldLabel(field));
  const shared = labels.some((label, index) => label && labels.indexOf(label) !== index);
  const beforeNames = uniqueNativeNames(before);
  const afterNames = uniqueNativeNames(after);
  return before.every((field, index) => {
    const next = after[index];
    if (!field?.id || field.id !== next?.id || fieldLabel(field) !== fieldLabel(next)) return false;
    const left = stableKey(field, beforeNames);
    const right = stableKey(next, afterNames);
    if (left || right) return left === right;
    return !shared;
  });
}

function uniqueIndex(fields, keyOf) {
  
  const groups = new Map();
  for (const field of fields) {
    const key = keyOf(field);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { field, count: 1 });
  }
  
  const unique = new Map();
  for (const [key, group] of groups) {
    if (group.count === 1) unique.set(key, group.field);
  }
  return unique;
}

function suppliedLabel(item, source) {
  return fieldLabel(source) || fieldLabel(item) || String(item?.id || "").trim() || "A field";
}

export function answersForRefreshedFields(before, after, labeled = []) {
  const prior = Array.isArray(before) ? before : [];
  const next = Array.isArray(after) ? after : [];
  const items = Array.isArray(labeled) ? labeled : [];
  if (sameFieldList(prior, next)) {
    const answers = answersByFieldId(next, items);
    
    const used = new Set();
    for (const field of next) {
      if (!field?.id || !Object.prototype.hasOwnProperty.call(answers, field.id)) continue;
      const hit = items.find((item) => item && item.id === field.id)
        ?? items.find((item) => item && !item.id && item.label && item.label === field.label);
      if (hit) used.add(hit);
    }
    return {
      answers,
      dropped: items
        .filter((item) => item && item.value != null && !used.has(item))
        .map((item) => suppliedLabel(item)),
    };
  }

  const beforeById = new Map(prior.filter((field) => field?.id).map((field) => [field.id, field]));
  const afterByNativeId = uniqueIndex(next, (field) => field?.nativeId || "");
  const afterByNativeName = uniqueIndex(next, (field) => field?.nativeName || "");
  const afterByLabel = uniqueIndex(next, (field) => fieldLabel(field));
  
  const picks = [];
  
  const dropped = [];
  for (const item of items) {
    if (!item || item.value == null) continue;
    const source = item.id ? beforeById.get(item.id) : undefined;
    const label = fieldLabel(source) || fieldLabel(item);
    let target;
    if (source?.nativeId) target = afterByNativeId.get(source.nativeId);
    if (!target && source?.nativeName && label) {
      const named = afterByNativeName.get(source.nativeName);
      if (named && fieldLabel(named) === label) target = named;
    }
    if (!target && label) target = afterByLabel.get(label);
    if (!target?.id) {
      dropped.push(suppliedLabel(item, source));
      continue;
    }
    picks.push({ id: target.id, value: String(item.value), label: suppliedLabel(item, source) });
  }
  
  const counts = new Map();
  for (const pick of picks) counts.set(pick.id, (counts.get(pick.id) || 0) + 1);
  
  const answers = {};
  for (const pick of picks) {
    if (counts.get(pick.id) === 1) answers[pick.id] = pick.value;
    else dropped.push(pick.label);
  }
  return { answers, dropped };
}
