
import { isJdRef, validateJdText } from "./jd-source.mjs";

export const ADD_JOB_TABS =  (["link", "paste"]);

export function tabForKey(current, key) {
  const i = ADD_JOB_TABS.indexOf(current);
  if (i < 0) return null;
  const n = ADD_JOB_TABS.length;
  if (key === "ArrowRight" || key === "ArrowDown") return ADD_JOB_TABS[(i + 1) % n];
  if (key === "ArrowLeft" || key === "ArrowUp") return ADD_JOB_TABS[(i - 1 + n) % n];
  if (key === "Home") return ADD_JOB_TABS[0];
  if (key === "End") return ADD_JOB_TABS[n - 1];
  return null;
}

export function pasteCaptureRequest({ text, company = "", role = "", evaluate }) {
  const checked = validateJdText(text);
  if (!checked.ok) return checked;
  return {
    ok: true,
    body: {
      source: "pasted",
      text: checked.text,
      company: String(company).trim(),
      role: String(role).trim(),

      pipeline: !evaluate,
    },
  };
}

export function readPasteResult(data, { evaluate }) {
  const d =  (data && typeof data === "object" ? data : null);
  if (!d || d.ok !== true) {
    const error = d && typeof d.error === "string" && d.error ? d.error : "Could not save the job description.";
    return { ok: false, message: error };
  }

  if (!isJdRef(d.reference)) return { ok: false, message: "Could not save the job description." };
  const reference =  (d.reference);
  const duplicate = d.duplicate === true;
  if (evaluate) return { ok: true, reference, duplicate, message: "Evaluating - watch it in the Workers tray." };
  let message = "Added to pipeline - not evaluated, job description saved.";
  if (duplicate) {

    message = d.archived === true
      ? "That job description is already in your pipeline. Its saved copy was missing, so it was saved again; no row was added."
      : "That job description is already in your pipeline - nothing changed.";
  }
  return { ok: true, reference, duplicate, message };
}

export function pasteJobLabels({ company = "", role = "", reference }) {
  const c = String(company).trim();
  const r = String(role).trim();
  return { title: `Evaluate · ${c || "pasted job description"}`, subtitle: r || reference };
}
