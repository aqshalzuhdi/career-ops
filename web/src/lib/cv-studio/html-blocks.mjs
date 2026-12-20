/**
 * Read a tailored CV's HTML as a tree of addressable blocks, and write it back
 * with blocks hidden, reordered, or retexted.
 *
 * The tailored HTML is the artifact the pdf flow renders, so the Studio edits
 * it in place instead of rebuilding it from a payload: the header, the template
 * CSS, and every block the user leaves alone come out byte for byte. The class
 * names are build-cv-html.mjs's markup contract, which the web pdf prompt also
 * fills.
 *
 * @typedef {{id: string, start: number, end: number, inner: [number, number], text: string}} Bullet
 * @typedef {{id: string, kind: "entry"|"tag"|"text", label: string, labelInner?: [number, number], start: number, end: number, bullets: Bullet[]}} Item
 * @typedef {{id: string, title: string, titleInner?: [number, number], kind: SectionKind, start: number, end: number, items: Item[]}} Section
 * @typedef {"summary"|"competencies"|"experience"|"projects"|"education"|"skills"|"other"} SectionKind
 * @typedef {{html: string, sections: Section[]}} BlockTree
 */

const ENTRY_CLASSES = ["job", "project", "edu-item", "cert-item", "award-item", "skill-item"];
const ENTRY_LABEL_CLASS = { job: "job-company", project: "project-title", "edu-item": "edu-title", "cert-item": "cert-title", "award-item": "award-title", "skill-item": "skill-category" };

const KIND_BY_CLASS = [
  ["summary-text", "summary"],
  ["competency-tag", "competencies"],
  ["job", "experience"],
  ["project", "projects"],
  ["edu-item", "education"],
  ["skill-item", "skills"],
];

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

/** @param {string} html */
export function htmlText(html) {
  let text = String(html);
  // Tags whose insides cannot hold another "<". Repeat until stable so a nested
  // scrape like <scr<script>ipt> collapses; then drop any leftover angle brackets.
  for (let prev = null; text !== prev; ) {
    prev = text;
    text = text.replace(/<\/?[a-zA-Z!][^<>]*>/g, "");
  }
  text = text.replace(/[<>]/g, " ");
  return text
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => {
      if (ENTITIES[e]) return ENTITIES[e];
      if (e[0] === "#") return String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** @param {string} text */
export function escapeHtml(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function closeOf(html, start, tag) {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return m.index + m[0].length;
  }
  return -1;
}

function elementsWithClass(html, from, to, tag, cls) {
  const re = new RegExp(`<${tag}\\b[^>]*class="(?:[^"]*\\s)?${cls}(?:\\s[^"]*)?"[^>]*>`, "gi");
  re.lastIndex = from;
  const out = [];
  for (let m = re.exec(html); m && m.index < to; m = re.exec(html)) {
    const end = closeOf(html, m.index, tag);
    if (end < 0 || end > to) break;
    out.push({ start: m.index, open: m.index + m[0].length, end });
    re.lastIndex = end;
  }
  return out;
}

function innerOf(el, tag) {
  return [el.open, el.end - `</${tag}>`.length];
}

function bulletsIn(html, from, to, prefix) {
  const out = [];
  const re = /<li\b[^>]*>/gi;
  re.lastIndex = from;
  for (let m = re.exec(html); m && m.index < to; m = re.exec(html)) {
    const close = html.indexOf("</li>", m.index);
    if (close < 0 || close > to) break;
    const inner = [m.index + m[0].length, close];
    out.push({ id: `${prefix}b${out.length}`, start: m.index, end: close + 5, inner, text: htmlText(html.slice(...inner)) });
    re.lastIndex = close + 5;
  }
  return out;
}

function sectionKind(body) {
  for (const [cls, kind] of KIND_BY_CLASS) if (new RegExp(`class="(?:[^"]*\\s)?${cls}(?:\\s|")`).test(body)) return kind;
  return "other";
}

/**
 * @param {string} html
 * @returns {BlockTree}
 */
export function parseBlocks(html) {
  const sections = elementsWithClass(html, 0, html.length, "div", "section").map((el, si) => {
    const id = `s${si}`;
    const titleEl = elementsWithClass(html, el.open, el.end, "div", "section-title")[0];
    const titleInner = titleEl ? /** @type {[number, number]} */ (innerOf(titleEl, "div")) : undefined;
    const title = titleInner ? htmlText(html.slice(...titleInner)) : "";
    const body = html.slice(el.open, el.end);
    const kind = sectionKind(body);
    /** @type {Item[]} */
    let items = [];
    if (kind === "summary") {
      const t = elementsWithClass(html, el.open, el.end, "div", "summary-text")[0];
      if (t) {
        const inner = /** @type {[number, number]} */ (innerOf(t, "div"));
        items = [{ id: `${id}i0`, kind: "text", label: title, start: t.start, end: t.end, bullets: [{ id: `${id}i0b0`, start: t.start, end: t.end, inner, text: htmlText(html.slice(...inner)) }] }];
      }
    } else if (kind === "competencies") {
      items = elementsWithClass(html, el.open, el.end, "span", "competency-tag").map((t, k) => {
        const labelInner = /** @type {[number, number]} */ (innerOf(t, "span"));
        return { id: `${id}i${k}`, kind: "tag", label: htmlText(html.slice(...labelInner)), labelInner, start: t.start, end: t.end, bullets: [] };
      });
    } else {
      const cls = ENTRY_CLASSES.find((c) => new RegExp(`class="${c}"`).test(body));
      if (cls) {
        items = elementsWithClass(html, el.open, el.end, "div", cls).map((e, k) => {
          const itemId = `${id}i${k}`;
          const slice = html.slice(e.open, e.end);
          const labelRe = new RegExp(`class="${ENTRY_LABEL_CLASS[cls]}"[^>]*>([\\s\\S]*?)</`);
          const labelMatch = labelRe.exec(slice);
          /** @type {[number, number] | undefined} */
          let labelInner;
          let label = "";
          if (labelMatch) {
            const fullOpen = e.open + labelMatch.index + labelMatch[0].indexOf(">") + 1;
            const rawInner = labelMatch[1].split("<")[0];
            labelInner = [fullOpen, fullOpen + rawInner.length];
            label = htmlText(rawInner);
          } else {
            label = htmlText(slice).slice(0, 80);
          }
          const closeEnd = e.end - 6;
          let bullets = bulletsIn(html, e.open, e.end, itemId);
          if (cls === "skill-item" && !bullets.length) {
            const catClose = labelMatch ? slice.indexOf("</span>", labelMatch.index) : -1;
            const textStart = catClose >= 0 ? e.open + catClose + 7 : e.open;
            const skillText = htmlText(html.slice(textStart, closeEnd));
            if (skillText || catClose >= 0) {
              bullets = [{ id: `${itemId}b0`, start: textStart, end: closeEnd, inner: [textStart, closeEnd], text: skillText }];
            }
          } else if (cls === "edu-item" && !bullets.length) {
            const descEl = elementsWithClass(html, e.open, e.end, "div", "edu-desc")[0];
            if (descEl) {
              const inner = /** @type {[number, number]} */ (innerOf(descEl, "div"));
              bullets = [{ id: `${itemId}b0`, start: descEl.start, end: descEl.end, inner, text: htmlText(html.slice(...inner)) }];
            }
          } else if ((cls === "cert-item" || cls === "award-item") && !bullets.length) {
            const prefixCls = cls === "cert-item" ? "cert" : "award";
            const orgEl = elementsWithClass(html, e.open, e.end, "span", `${prefixCls}-org`)[0];
            const yearEl = elementsWithClass(html, e.open, e.end, "span", `${prefixCls}-year`)[0];
            const extraEls = [orgEl, yearEl].filter(Boolean);
            bullets = extraEls.map((x, bi) => {
              const inner = /** @type {[number, number]} */ (innerOf(x, "span"));
              return { id: `${itemId}b${bi}`, start: x.start, end: x.end, inner, text: htmlText(html.slice(...inner)) };
            }).filter((b) => b.text.length > 0);
          }
          return { id: itemId, kind: "entry", label: label.replace(/:$/, ""), labelInner, start: e.start, end: e.end, bullets };
        });
      }
    }
    return { id, title, titleInner, kind, start: el.start, end: el.end, items };
  });
  return { html, sections };
}

/**
 * The visible state of each block. Absent ids keep their source order and text.
 *
 * @typedef {{hidden: Set<string>, order: Record<string, string[]>, text: Record<string, string>, sectionTitles?: Record<string, string>, itemLabels?: Record<string, string>}} BlockView
 */

/** @template {{id: string}} T @param {T[]} children @param {string[] | undefined} order @returns {T[]} */
export function arrange(children, order) {
  if (!order) return children;
  const byId = new Map(children.map((c) => [c.id, c]));
  const picked = order.map((id) => byId.get(id)).filter(Boolean);
  return [...picked, ...children.filter((c) => !order.includes(c.id))];
}

function renderRange(html, start, end, children, ordered, hidden, renderChild) {
  const slots = [...children].sort((a, b) => a.start - b.start);
  if (!slots.length) return html.slice(start, end);
  const gaps = slots.slice(1).map((s, k) => html.slice(slots[k].end, s.start));
  const visible = ordered.filter((c) => !hidden.has(c.id));
  let out = html.slice(start, slots[0].start);
  visible.forEach((c, k) => {
    out += renderChild(c);
    // A lone source slot has no gap to copy; only added bullets can follow it.
    if (k < visible.length - 1) out += gaps[Math.min(k, gaps.length - 1)] ?? "\n    ";
  });
  return out + html.slice(slots[slots.length - 1].end, end);
}

/**
 * A bullet that is not in the tailored HTML (one the tailor dropped and the
 * user added back). Its id takes part in `view.order` like a source bullet's.
 *
 * @typedef {{id: string, text: string}} AddedBullet
 * @typedef {{id: string, title: string, kind: string, rows: {id: string, text: string, keywords?: string[]}[]}} CustomSectionInput
 */

/**
 * @param {BlockTree} tree
 * @param {BlockView} view
 * @param {{added?: Record<string, AddedBullet[]>, customSections?: CustomSectionInput[]}} [extra] new bullets for an entry, by item id;
 *   placed by `view.order`, after the source bullets when the order does not name them
 * @returns {string}
 */
export function renderBlocks(tree, view, extra = {}) {
  const { html } = tree;
  const renderBullet = (b) => {
    const text = view.text[b.id];
    if (text === undefined) return html.slice(b.start, b.end);
    return html.slice(b.start, b.inner[0]) + escapeHtml(text) + html.slice(b.inner[1], b.end);
  };
  const applyLabel = (chunk, item) => {
    const nextLabel = view.itemLabels?.[item.id];
    if (nextLabel === undefined || !item.labelInner) return chunk;
    const [ls, le] = item.labelInner;
    if (ls < item.start || le > item.end) return chunk;
    const relStart = ls - item.start;
    const relEnd = le - item.start;
    const keepColon = html.slice(ls, le).trimEnd().endsWith(":");
    const replacement = escapeHtml(nextLabel) + (keepColon ? ":" : "");
    return chunk.slice(0, relStart) + replacement + chunk.slice(relEnd);
  };
  const renderItem = (item) => {
    if (!item.bullets.length) {
      return applyLabel(html.slice(item.start, item.end), item);
    }
    const added = (extra.added?.[item.id] ?? []).filter((a) => a.text.trim());
    const itemHtml = html.slice(item.start, item.end);
    const isSkillItem = /class="(?:[^"]*\s)?skill-item(?:\s|")/.test(itemHtml);
    if (!added.length) {
      const rendered = renderRange(html, item.start, item.end, item.bullets, arrange(item.bullets, view.order[item.id]), view.hidden, renderBullet);
      return applyLabel(rendered, item);
    }
    if (isSkillItem) {
      const rendered = renderRange(html, item.start, item.end, item.bullets, arrange(item.bullets, view.order[item.id]), view.hidden, renderBullet);
      const closeIdx = rendered.lastIndexOf("</div>");
      const extraText = added.map((a) => escapeHtml(a.text)).join(", ");
      const merged = closeIdx >= 0
        ? rendered.slice(0, closeIdx) + (rendered.slice(0, closeIdx).trimEnd().endsWith(">") ? "" : ", ") + extraText + rendered.slice(closeIdx)
        : rendered + ", " + extraText;
      return applyLabel(merged, item);
    }
    const isSummary = item.kind === "text";
    const closeTag = isSummary ? "</p>" : "</li>";
    const openTag = isSummary ? '<p class="summary-text">' : html.slice(item.bullets[0].start, item.bullets[0].inner[0]);
    const fresh = added.map((a) => ({ id: a.id, markup: `${openTag}${escapeHtml(a.text)}${closeTag}` }));
    /** @type {(Bullet | {id: string, markup: string})[]} */
    const all = [...item.bullets, ...fresh];
    const rendered = renderRange(html, item.start, item.end, item.bullets, arrange(all, view.order[item.id]), view.hidden, (c) => ("markup" in c ? c.markup : renderBullet(c)));
    return applyLabel(rendered, item);
  };
  const renderSection = (s) => {
    if (s.items.length && s.items.every((i) => view.hidden.has(i.id))) return "";
    let chunk = renderRange(html, s.start, s.end, s.items, arrange(s.items, view.order[s.id]), view.hidden, renderItem);
    const nextTitle = view.sectionTitles?.[s.id];
    if (nextTitle !== undefined && s.titleInner) {
      const [ts, te] = s.titleInner;
      if (ts >= s.start && te <= s.end) {
        const relStart = ts - s.start;
        const relEnd = te - s.start;
        chunk = chunk.slice(0, relStart) + escapeHtml(nextTitle) + chunk.slice(relEnd);
      }
    }
    return chunk;
  };
  let out = renderRange(html, 0, html.length, tree.sections, arrange(tree.sections, view.order.root), view.hidden, renderSection);
  const customSections = (extra.customSections ?? []).filter((s) => (s.rows ?? []).some((r) => r.text.trim()));
  if (customSections.length) {
    const customHtml = customSections.map((s) => {
      const visibleRows = s.rows.filter((r) => r.text.trim());
      const body = s.kind === "summary"
        ? visibleRows.map((r) => `<p class="summary-text">${escapeHtml(r.text)}</p>`).join("\n")
        : s.kind === "competencies"
          ? `<div class="competencies">${visibleRows.map((r) => `<span class="competency-tag">${escapeHtml(r.text)}</span>`).join(" ")}</div>`
          : `<ul>${visibleRows.map((r) => `<li>${escapeHtml(r.text)}</li>`).join("\n")}</ul>`;
      return `<section class="section"><h2 class="section-title">${escapeHtml(s.title)}</h2>${body}</section>`;
    }).join("\n");
    const lastSectionClose = out.lastIndexOf("</section>");
    if (lastSectionClose >= 0) {
      const insertAt = lastSectionClose + "</section>".length;
      out = out.slice(0, insertAt) + "\n" + customHtml + out.slice(insertAt);
    } else if (out.includes("</body>")) {
      out = out.replace("</body>", `${customHtml}\n</body>`);
    } else {
      out += "\n" + customHtml;
    }
  }
  return out;
}
