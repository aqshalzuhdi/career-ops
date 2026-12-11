import type { Page, Frame } from "playwright-core";

export type ApplyField = {
  id: string;
  type: "text" | "email" | "tel" | "url" | "number" | "date" | "textarea" | "select" | "checkbox" | "radio" | "file" | "password";
  label: string;
  required: boolean;
  options?: string[];
  maxLength?: number;
  value?: string;
  combobox?: boolean;
  nativeId?: string;
  nativeName?: string;
};

export type ExtractedForm = { title: string; url: string; fields: ApplyField[] };

export async function extractForm(ctx: Page | Frame): Promise<ExtractedForm> {
  const data = await ctx.evaluate(() => {
    const normalize = (s: string | null | undefined) => (s || "").replace(/\s+/g, " ").trim();

    const clean = (s: string | null | undefined) => normalize(s).slice(0, 160);
    const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.trim());

    const isGenericPh = (s: string) => /^(start typing|select\b|choose|search\b|type\b|--|please select|e\.?g\.?)/i.test(s.trim());

    const ok = (s: string | null | undefined) => {
      const t = (s || "").trim();
      return t && !isUuid(t) && !isGenericPh(t) ? t : "";
    };

    const pure = (node: Element | null): string => {
      if (!node) return "";
      const c = node.cloneNode(true) as Element;
      c.querySelectorAll?.("input, select, textarea, option, button, [role=option], [class*='menu' i]").forEach((n) => n.remove());
      return normalize(c.textContent);
    };

    const textWithoutRadios = (node: Element): string => {
      const copy = node.cloneNode(true) as Element;
      copy.querySelectorAll("input[type=radio]").forEach((radio) => {
        const id = (radio as HTMLInputElement).id;
        const wrapped = radio.closest("label");
        if (wrapped && wrapped !== copy && copy.contains(wrapped)) wrapped.remove();
        else radio.remove();
        if (!id) return;
        copy.querySelectorAll("label").forEach((label) => {
          if (label !== copy && label.getAttribute("for") === id) label.remove();
        });
      });
      return normalize(copy.textContent);
    };

    function fieldGroup(el: Element): Element | null {
      return el.closest(
        '[class*="field-entry" i], [class*="fieldEntry" i], [class*="form-group" i], [class*="question" i], [class*="field__" i], [class*="__field" i], fieldset, [class*="field" i]',
      );
    }

    function isEligibleControl(node: Element): boolean {
      const tag = node.tagName.toLowerCase();
      const type = ((node as HTMLInputElement).type || "").toLowerCase();
      if (tag === "input" && ["hidden", "submit", "button", "image", "reset"].includes(type)) return false;

      if ((node as HTMLElement).offsetParent === null || getComputedStyle(node).visibility === "hidden") {

        if (type !== "radio" && type !== "checkbox") return false;
        const rendered = (proxy: Element | null) =>
          !!proxy && proxy.getClientRects().length > 0 && getComputedStyle(proxy).visibility !== "hidden";
        const labels = Array.from((node as HTMLInputElement).labels ?? []);
        if (!labels.some(rendered) && !rendered(node.parentElement)) return false;
      }
      if (node.closest('[class*="autofill" i]')) return false;
      return true;
    }

    function hasOtherControl(container: Element, el: Element): boolean {
      const ownName = (el as HTMLInputElement).name;
      for (const node of Array.from(container.querySelectorAll("input, textarea, select"))) {
        if (node === el || !isEligibleControl(node)) continue;
        const type = ((node as HTMLInputElement).type || "").toLowerCase();
        if (type === "radio" && ownName && (node as HTMLInputElement).name === ownName) continue;
        const dummy = node.closest('[class*="select__"], .select-shell') && node.getAttribute("role") !== "combobox";
        if (dummy && el.getAttribute("role") === "combobox") continue;
        return true;
      }
      return false;
    }

    function isVisibleNode(node: Element): boolean {

      if (getComputedStyle(node).visibility === "hidden") return false;
      let current: HTMLElement | null = node as HTMLElement;
      while (current && current !== document.body) {
        if (current.offsetParent !== null) return true;
        if (getComputedStyle(current).display !== "contents") return false;
        current = current.parentElement;
      }
      return current === document.body;
    }

    function labelFor(el: Element): string {
      const aria = el.getAttribute("aria-label");
      if (ok(aria)) return aria!;
      const labelledby = el.getAttribute("aria-labelledby");
      if (labelledby) {
        const t = labelledby.split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ");
        if (ok(t)) return t;
      }
      const id = (el as HTMLElement).id;
      if (id) {
        const l = document.querySelector(`label[for="${CSS.escape(id)}"]`);
        if (l && ok(pure(l))) return pure(l);
      }
      const parentLabel = el.closest("label");
      if (parentLabel && ok(pure(parentLabel))) return pure(parentLabel);

      const grp = fieldGroup(el);
      if (grp && !hasOtherControl(grp, el)) {
        const lab = Array.from(grp.querySelectorAll(
          'label, legend, [class*="question-title" i], [class*="heading" i], [class*="label" i], [class*="title" i]',
        )).find((node) => isVisibleNode(node));
        if (lab && ok(pure(lab))) return pure(lab);
      }
      let c: Element | null = el.parentElement;
      for (let i = 0; i < 4 && c; i++, c = c.parentElement) {
        if (hasOtherControl(c, el)) break;
        const lab = Array.from(c.querySelectorAll('label, legend, [class*="label" i], [class*="title" i], h3, h4, h5'))
          .find((node) => isVisibleNode(node));
        if (lab && ok(pure(lab))) return pure(lab);
      }
      const ph = (el as HTMLInputElement).placeholder;
      if (ok(ph)) return ph;
      const name = (el as HTMLInputElement).name;
      return ok(name);
    }

    function groupLabel(firstRadio: Element, options: string[]): string {
      const rg = firstRadio.closest("[role=radiogroup], fieldset");
      if (rg) {
        const al = rg.getAttribute("aria-label");
        if (al) return al;
        const lb = rg.getAttribute("aria-labelledby");
        if (lb) {
          const t = lb.split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ");
          if (t.trim()) return t;
        }
        const legend = rg.querySelector("legend");
        if (legend?.textContent?.trim()) return legend.textContent;
      }
      const optSet = new Set(options.map((o) => o.toLowerCase()));
      const container = fieldGroup(firstRadio) || firstRadio.parentElement?.parentElement || firstRadio.parentElement;
      if (container && !hasOtherControl(container, firstRadio)) {
        const cands = container.querySelectorAll(
          'label, legend, h1, h2, h3, h4, h5, h6, [class*="question-title" i], [class*="heading" i], [class*="label" i], [class*="title" i], [class*="question" i]',
        );
        for (const c of Array.from(cands)) {
          if (!isVisibleNode(c)) continue;
          const t = c.querySelectorAll("input[type=radio]").length > 1 ? textWithoutRadios(c) : pure(c);

          if (t && t.length > 2 && !optSet.has(t.toLowerCase()) && !isUuid(t) && !isGenericPh(t)) return t;
        }
      }
      return "";
    }

    for (const stale of Array.from(document.querySelectorAll("[data-co-field], [data-co-option], [data-co-consent]"))) {
      stale.removeAttribute("data-co-field");
      stale.removeAttribute("data-co-option");
      stale.removeAttribute("data-co-consent");
    }

    const sameForm = (a: Element, b: Element) => (a as HTMLInputElement).form === (b as HTMLInputElement).form;
    const fields: Array<Record<string, unknown>> = [];
    const seenRadio = new Set<Element>();
    const seenCheckbox = new Set<Element>();
    const els = Array.from(document.querySelectorAll("input, textarea, select"));
    let n = 0;

    for (const el of els) {
      const tag = el.tagName.toLowerCase();
      const itype = ((el as HTMLInputElement).type || "").toLowerCase();
      if (!isEligibleControl(el)) continue;

      const inReactSelect = (el as Element).closest('[class*="select__"], .select-shell');
      const isCombobox = el.getAttribute("role") === "combobox";
      if (inReactSelect && tag === "input" && !isCombobox) continue;

      const domRequired = (el as HTMLInputElement).required || el.getAttribute("aria-required") === "true";

      const requiredFor = (label: string) => domRequired || /\*\s*$/.test(normalize(label));
      const nativeId = (el as HTMLElement).id || undefined;
      const nativeName = (el as HTMLInputElement).name || undefined;
      const fid = `co${n++}`;

      if (isCombobox) {
        el.setAttribute("data-co-field", fid);
        const labelRaw = labelFor(el);
        const label = clean(labelRaw);
        fields.push({ id: fid, type: "select", combobox: true, label, required: requiredFor(labelRaw), options: [], nativeId, nativeName });
        continue;
      }

      if (itype === "radio") {
        const name = (el as HTMLInputElement).name;
        if (seenRadio.has(el)) {
          n--;
          continue;
        }
        const allRadios = Array.from(document.querySelectorAll(`input[type=radio][name="${CSS.escape(name)}"]`)).filter((r) => sameForm(r, el));
        if (name) allRadios.forEach((r) => seenRadio.add(r));
        const allLabels = allRadios.map((r) => normalize(labelFor(r)));

        const group = allRadios.filter(isEligibleControl);
        const fullLabels = group.map((r) => allLabels[allRadios.indexOf(r)]);

        const judged = fullLabels.length > 1 ? fullLabels : allLabels;
        const shared = judged.length > 1 && judged.every((text) => text && text === judged[0]);
        const options = group.map((r, i) => {
          const value = clean((r as HTMLInputElement).value);
          const full = fullLabels[i];
          const text = clean(full);
          const rawName = (r as HTMLInputElement).name || "";
          if (!full || full === rawName || (shared && value)) return value || text;
          return text || value;
        }).filter(Boolean);

        const matchTexts = shared
          ? options
          : fullLabels.map((full, i) => full || normalize((group[i] as HTMLInputElement).value)).filter(Boolean);
        group.forEach((r, i) => {
          r.setAttribute("data-co-field", fid);
          r.setAttribute("data-co-option", options[i] ?? String(i));
        });
        const radioRaw = groupLabel(el, matchTexts);
        const radioLabel = clean(radioRaw) || name;
        fields.push({ id: fid, type: "radio", label: radioLabel, required: requiredFor(clean(radioRaw) ? radioRaw : (name || "")), options });
        continue;
      }

      if (itype === "checkbox") {
        const boxName = (el as HTMLInputElement).name;

        const allBoxes = boxName
          ? Array.from(document.querySelectorAll(`input[type=checkbox][name="${CSS.escape(boxName)}"]`)).filter((box) => sameForm(box, el))
          : [el];
        if (allBoxes.length > 1) {
          if (seenCheckbox.has(el)) {
            n--;
            continue;
          }
          allBoxes.forEach((box) => seenCheckbox.add(box));
          const allLabels = allBoxes.map((box) => normalize(labelFor(box)));

          const boxes = allBoxes.filter(isEligibleControl);
          const fullLabels = boxes.map((box) => allLabels[allBoxes.indexOf(box)]);

          const judged = fullLabels.length > 1 ? fullLabels : allLabels;
          const shared = judged.length > 1 && judged.every((text) => text && text === judged[0]);
          const optionText = (box: Element, i: number) => {
            const value = clean((box as HTMLInputElement).value);
            const full = fullLabels[i] || "";
            const text = clean(full);
            const rawName = (box as HTMLInputElement).name || "";
            if (!full || full === rawName || (shared && value)) return value || text;
            return text || value;
          };
          const options = boxes.map((box, i) => optionText(box, i)).filter(Boolean);

          const consentLabel = (text: string) => /\b(i (have )?read|i agree|i consent|i accept|consent to|privacy notice|terms|gdpr|data protection)\b/i.test(text);
          boxes.forEach((box, i) => {
            box.setAttribute("data-co-field", fid);
            const shown = optionText(box, i) || String(i);
            box.setAttribute("data-co-option", shown);

            if (consentLabel(fullLabels[i] || "") || consentLabel(shown)) box.setAttribute("data-co-consent", "1");
          });
          const matchTexts = shared
            ? options
            : fullLabels.map((full, i) => full || normalize((boxes[i] as HTMLInputElement).value)).filter(Boolean);
          const boxRaw = groupLabel(el, matchTexts.length ? matchTexts : options);
          const boxLabel = clean(boxRaw) || boxName;
          fields.push({ id: fid, type: "checkbox", label: boxLabel, required: requiredFor(clean(boxRaw) ? boxRaw : (boxName || "")), options });
          continue;
        }
      }

      el.setAttribute("data-co-field", fid);

      if (tag === "select") {
        const options = Array.from((el as HTMLSelectElement).options).map((o) => clean(o.textContent)).filter((o) => o && !/^(select|choose|--)/i.test(o));
        const selectRaw = labelFor(el);
        const selectLabel = clean(selectRaw);
        fields.push({ id: fid, type: "select", label: selectLabel, required: requiredFor(selectRaw), options, nativeId, nativeName });
        continue;
      }
      const type = tag === "textarea" ? "textarea" : ["email", "tel", "url", "number", "date", "checkbox", "file", "password"].includes(itype) ? itype : "text";
      const ml = (el as HTMLInputElement).maxLength;
      const labelRaw = labelFor(el);
      const label = clean(labelRaw);
      fields.push({
        id: fid,
        type,
        label,
        required: requiredFor(labelRaw),
        maxLength: ml && ml > 0 ? ml : undefined,
        value: (el as HTMLInputElement).value || undefined,
        nativeId,
        nativeName,
      });
    }
    return { title: document.title, fields };
  });

  return { title: data.title, url: ctx.url(), fields: data.fields as ApplyField[] };
}
