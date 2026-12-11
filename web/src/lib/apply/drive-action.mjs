

import { isSubmitControl, snapshotLabel } from "./submit-guard.mjs";

export const factsOf = (el, ref) => {
  const field =  (el);
  const tag = el.tagName.toLowerCase();
  const flat = ( s) => (s || "").replace(/\s+/g, " ").trim();

  let aria = flat(el.getAttribute("aria-label"));
  if (!aria) {
    const ids = flat(el.getAttribute("aria-labelledby")).split(" ").filter(Boolean);
    aria = flat(ids.map((id) => document.getElementById(id)?.textContent || "").join(" ")).slice(0, 200);
  }
  const labelText = (node) => {
    const id = node.getAttribute("id");
    const external = id && typeof document !== "undefined" ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
    const wrap = node.closest("label");
    const host = external || wrap;
    if (!host) return "";
    const copy = host.cloneNode(true);
    copy.querySelectorAll("input, select, textarea, button").forEach((control) => control.remove());
    return flat(copy.textContent).slice(0, 200);
  };
  const ownLabel = labelText(el);

  const usable = (s) => {
    const t = flat(s);
    if (!t) return "";
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return "";
    if (/^(start typing|select\b|choose|search\b|type\b|--|please select|e\.?g\.?)/i.test(t)) return "";
    return t.slice(0, 200);
  };
  const choiceLabel = (node) => {
    const named = usable(node.getAttribute("aria-label"));
    if (named) return named;
    const ids = flat(node.getAttribute("aria-labelledby")).split(" ").filter(Boolean);
    if (ids.length && typeof document !== "undefined") {
      const fromIds = usable(ids.map((id) => document.getElementById(id)?.textContent || "").join(" "));
      if (fromIds) return fromIds;
    }
    return labelText(node);
  };
  const option = (() => {
    const type = flat(el.getAttribute("type")).toLowerCase();
    if (type !== "radio" && type !== "checkbox") return "";
    const value = flat(field.value);
    const name = field.name || "";
    const ownChoice = choiceLabel(el);
    let labels = [ownChoice];
    if (name && typeof document !== "undefined") {

      const nodes = Array.from(document.querySelectorAll(`input[type="${CSS.escape(type)}"][name="${CSS.escape(name)}"]`))
        .filter((node) => node.form === field.form);
      if (nodes.length) labels = nodes.map((node) => choiceLabel(node));
    }
    const shared = labels.length > 1 && labels.every((text) => text && text === labels[0]);

    if (!ownChoice || ownChoice === name || (shared && value)) return (value || ownChoice).slice(0, 200);
    return (ownChoice || value).slice(0, 200);
  })();

  const pure = (node) => {
    if (!node) return "";
    if (typeof node.cloneNode !== "function") return flat(node.textContent);
    const copy = node.cloneNode(true);
    if (copy.querySelectorAll) copy.querySelectorAll("input, select, textarea, option, button, [role=option]").forEach((control) => control.remove());
    return flat(copy.textContent);
  };
  const shown = (node) => {

    if (typeof getComputedStyle === "function" && getComputedStyle(node).visibility === "hidden") return false;
    let current = node;
    const body = typeof document !== "undefined" ? document.body : null;
    while (current && current !== body) {
      if (current.offsetParent != null) return true;
      if (typeof getComputedStyle !== "function") return false;
      if (getComputedStyle(current).display !== "contents") return false;
      current = current.parentElement;
    }
    return body != null && current === body;
  };
  const otherControl = (container) => {
    if (!container?.querySelectorAll) return false;
    const ownName = field.name || "";
    for (const node of Array.from(container.querySelectorAll("input, textarea, select"))) {
      if (node === el) continue;
      const nodeType = flat(node.getAttribute?.("type")).toLowerCase();
      const nodeTag = String(node.tagName || "").toLowerCase();
      if (nodeTag === "input" && ["hidden", "submit", "button", "image", "reset"].includes(nodeType)) continue;

      const hiddenStyle = (n) => typeof getComputedStyle === "function" && getComputedStyle(n).visibility === "hidden";
      if (node.offsetParent == null || hiddenStyle(node)) {
        if (nodeType !== "radio" && nodeType !== "checkbox") continue;
        const rendered = (proxy) =>
          !!proxy && (typeof proxy.getClientRects !== "function" || proxy.getClientRects().length > 0) && !hiddenStyle(proxy);
        const labels = Array.from(node.labels ?? []);
        if (!labels.some(rendered) && !rendered(node.parentElement)) continue;
      }
      if (typeof node.closest === "function" && node.closest('[class*="autofill" i]')) continue;
      if (nodeType === "radio" && ownName && (node.name || "") === ownName) continue;
      const shell = typeof node.closest === "function" && node.closest('[class*="select__"], .select-shell');
      if (shell && node.getAttribute?.("role") !== "combobox" && el.getAttribute("role") === "combobox") continue;
      return true;
    }
    return false;
  };
  const firstShown = (container, selector) => {
    if (!container?.querySelectorAll) return "";
    const lab = Array.from(container.querySelectorAll(selector)).find((node) => shown(node));
    return lab ? usable(pure(lab)) : "";
  };
  const identity = (() => {
    const named = usable(aria);
    if (named) return named;
    const fromLabel = usable(ownLabel);
    if (fromLabel) return fromLabel;
    const grp = typeof el.closest === "function"
      ? el.closest('[class*="field-entry" i], [class*="fieldEntry" i], [class*="form-group" i], [class*="question" i], [class*="field__" i], [class*="__field" i], fieldset, [class*="field" i]')
      : null;
    if (grp && !otherControl(grp)) {
      const fromGroup = firstShown(grp, 'label, legend, [class*="question-title" i], [class*="heading" i], [class*="label" i], [class*="title" i]');
      if (fromGroup) return fromGroup;
    }
    let parent = el.parentElement;
    for (let i = 0; i < 4 && parent; i += 1, parent = parent.parentElement) {
      if (otherControl(parent)) break;
      const fromParent = firstShown(parent, 'label, legend, [class*="label" i], [class*="title" i], h3, h4, h5');
      if (fromParent) return fromParent;
    }
    return usable(field.placeholder) || usable(field.name);
  })();
  return {
    ref: ref || el.getAttribute("data-co-ref") || "",
    tag,
    type: flat(el.getAttribute("type")).toLowerCase(),
    role: flat(el.getAttribute("role")).toLowerCase() || (tag === "a" ? "link" : tag),

    inForm: Boolean(field.form) || el.closest("form") !== null,
    aria,
    placeholder: field.placeholder || "",

    text: flat(el.textContent).slice(0, 200),
    value: field.value || "",
    name: field.name || "",

    title: flat(el.getAttribute("title")).slice(0, 200),
    alt: flat(el.getAttribute("alt")).slice(0, 200),
    group: (() => {
      const rg = el.closest("[role=radiogroup], fieldset");
      if (!rg) return "";
      const own = flat(rg.getAttribute("aria-label"));
      if (own) return own.slice(0, 200);
      const ids = flat(rg.getAttribute("aria-labelledby")).split(" ").filter(Boolean);
      const named = flat(ids.map((id) => document.getElementById(id)?.textContent || "").join(" "));
      if (named) return named.slice(0, 200);
      return flat(rg.querySelector("legend")?.textContent || "").slice(0, 200);
    })(),
    question: ownLabel,
    option,
    identity,
  };
};

function usableName(text) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return "";
  if (/^(start typing|select\b|choose|search\b|type\b|--|please select|e\.?g\.?)/i.test(t)) return "";
  return t.slice(0, 200);
}

export function listedFieldLabel(facts) {
  return facts?.identity || usableName(facts?.aria) || usableName(facts?.question) || snapshotLabel(facts || {});
}

export function snapshotChoiceLine(ref, kind, label, option) {
  const choice = option && option !== label ? ` option "${option}"` : "";
  return `[${ref}] ${kind} "${label}"${choice}`;
}

export async function executeAction(page, frame, act, actionable) {
  let detail = "";
  let note = "";
  
  let refusal;
  
  let handle = null;
  try {

    const ref = act.ref !== undefined && actionable.has(act.ref) ? act.ref : null;
    handle = ref !== null ? await frame.$(`[data-co-ref="${ref}"]`).catch(() => null) : null;
    const now = handle ? await handle.evaluate(factsOf, ref).catch(() => null) : null;
    const label = now ? snapshotLabel(now) : "";

    const identity = now ? listedFieldLabel(now) : "";
    const target = now && !isSubmitControl(now) ? handle : null;
    const expected = act.expected;
    const drifted = !!(expected && now && (
      label !== (expected.label || "")
      || (now.group || "") !== (expected.group || "")
      || (now.question || "") !== (expected.question || "")
      || (now.option || "") !== (expected.option || "")
      || (expected.identity !== undefined && identity !== expected.identity)
    ));
    if (act.ref !== undefined && !target) {

      const named = String(act.ref).slice(0, 24);
      if (ref === null) {
        refusal = "not-offered";
        note = "not offered this turn";
        detail = `blocked ref ${named} (not offered this turn)`;
      } else if (!now) {
        refusal = "gone";
        note = "element gone";
        detail = `blocked ref ${named} (gone)`;
      } else {
        refusal = "submit-control";
        note = "refused to click a submit control (the human submits)";
        detail = `blocked submit "${label.slice(0, 40)}"`;
      }
    } else if (drifted && target) {

      note = "left blank";
      detail = "blocked a field whose label changed";
    } else if (act.action === "click" && target) {

      const nativeChoice = now.type === "radio" || now.type === "checkbox";
      const roleChoice = now.role === "radio" || now.role === "checkbox";
      const listedOn = act.ensureChecked && roleChoice
        ? await target.evaluate((el) => el.getAttribute("aria-checked") === "true").catch(() => false)
        : false;
      if (act.ensureChecked && !nativeChoice && !roleChoice) {
        note = "left blank";
        detail = "check blocked on a control that is not a choice";
      } else if (act.ensureChecked && nativeChoice) {
        detail = `check "${label.slice(0, 40)}"`;
        await target.scrollIntoViewIfNeeded().catch(() => {});
        await Promise.all([page.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {}), target.check({ timeout: 6000 })]);
      } else if (listedOn) {
        detail = `check "${label.slice(0, 40)}"`;
      } else {
        detail = `click "${label.slice(0, 40)}"`;
        await target.scrollIntoViewIfNeeded().catch(() => {});
        await Promise.all([page.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {}), target.click({ timeout: 6000 })]);
      }
    } else if (act.action === "type" && target) {
      const choice = now.type === "radio" || now.type === "checkbox" || now.role === "radio" || now.role === "checkbox";
      if (choice) {

        note = "left blank";
        detail = "type blocked on a choice control";
      } else {
        detail = `type into ${label.slice(0, 40) || ref}`;

        await target.fill(act.text || "").catch(async () => {
          await target.click({ timeout: 6000 });
          await page.keyboard.insertText(String(act.text || "").replace(/[\r\n]+/g, " "));
        });
      }
    } else if (act.action === "select" && target) {
      detail = `select "${act.value}"`;
      await target.selectOption({ label: act.value || "" }, { timeout: 6000 }).catch(() => target.selectOption(act.value || "", { timeout: 6000 }));
    } else if (act.action === "scroll") {
      detail = "scroll";
      await page.evaluate(() => window.scrollBy(0, 700)).catch(() => {});
    } else {
      detail = `unknown action ${act.action}`;
    }
  } catch (e) {
    detail = `${act.action} failed: ${e instanceof Error ? e.message.slice(0, 50) : "err"}`;
  } finally {
    await handle?.dispose().catch(() => {});
  }
  return { detail, note, refusal };
}
