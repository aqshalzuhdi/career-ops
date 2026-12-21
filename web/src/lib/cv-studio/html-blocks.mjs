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
 * @typedef {"bullet"|"role"|"period"|"context"|"location"|"badge"|"desc"|"tech"|"org"|"year"|"skills"|"text"} BulletField
 * @typedef {{id: string, start: number, end: number, inner: [number, number], text: string, field?: BulletField}} Bullet
 * @typedef {{id: string, kind: "entry"|"tag"|"text", label: string, labelInner?: [number, number], start: number, end: number, bullets: Bullet[]}} Item
 * @typedef {{id: string, title: string, titleInner?: [number, number], kind: SectionKind, start: number, end: number, items: Item[]}} Section
 * @typedef {"summary"|"competencies"|"experience"|"projects"|"education"|"certifications"|"awards"|"interests"|"skills"|"other"} SectionKind
 * @typedef {{html: string, sections: Section[]}} BlockTree
 */

const ENTRY_CLASSES = ["job", "project", "edu-item", "cert-item", "award-item", "skill-item"];
const ENTRY_LABEL_CLASS = {
  job: "job-company",
  project: "project-title",
  "edu-item": "edu-title",
  "cert-item": "cert-title",
  "award-item": "award-title",
  "skill-item": "skill-category",
};

const KIND_BY_CLASS = [
  ["summary-text", "summary"],
  ["competency-tag", "competencies"],
  ["competency-item", "competencies"],
  ["job", "experience"],
  ["project", "projects"],
  ["edu-item", "education"],
  ["cert-item", "certifications"],
  ["award-item", "awards"],
  ["interests-line", "interests"],
  ["skill-item", "skills"],
];

/** @type {Record<string, Array<{cls: string, field: BulletField, tags: string[], keepEmpty?: boolean}>>} */
const ENTRY_FIELD_SPECS = {
  job: [
    { cls: "job-role", field: "role", tags: ["div", "span", "p"] },
    { cls: "job-period", field: "period", tags: ["span", "div"] },
    { cls: "job-context", field: "context", tags: ["div", "p", "span"] },
    { cls: "job-location", field: "location", tags: ["div", "span"] },
  ],
  project: [
    { cls: "project-badge", field: "badge", tags: ["span", "div"] },
    { cls: "project-desc", field: "desc", tags: ["div", "p"] },
    { cls: "project-tech", field: "tech", tags: ["div", "span", "p"] },
  ],
  "edu-item": [
    { cls: "edu-org", field: "org", tags: ["span", "div"] },
    { cls: "edu-year", field: "year", tags: ["div", "span"] },
    { cls: "edu-location", field: "location", tags: ["div", "span"] },
    { cls: "edu-desc", field: "desc", tags: ["div", "p"] },
  ],
  "cert-item": [
    { cls: "cert-org", field: "org", tags: ["span", "div"] },
    { cls: "cert-year", field: "year", tags: ["span", "div"] },
    { cls: "cert-desc", field: "desc", tags: ["div", "p"] },
  ],
  "award-item": [
    { cls: "award-org", field: "org", tags: ["span", "div"] },
    { cls: "award-year", field: "year", tags: ["span", "div"] },
    { cls: "award-desc", field: "desc", tags: ["div", "p"] },
  ],
};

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

function elementsWithClassAnyTag(html, from, to, tags, cls) {
  const out = [];
  for (const tag of tags) {
    for (const el of elementsWithClass(html, from, to, tag, cls)) {
      out.push({ ...el, tag });
    }
  }
  return out.sort((a, b) => a.start - b.start);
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
    out.push({
      id: `${prefix}b${out.length}`,
      start: m.index,
      end: close + 5,
      inner: /** @type {[number, number]} */ (inner),
      text: htmlText(html.slice(...inner)),
      field: /** @type {BulletField} */ ("bullet"),
    });
    re.lastIndex = close + 5;
  }
  return out;
}

function genericBlockBullets(html, from, to) {
  /** @type {Array<{start: number, end: number, inner: [number, number], text: string, field: BulletField}>} */
  const out = [];
  const re = /<(p|div)\b[^>]*>/gi;
  re.lastIndex = from;
  for (let m = re.exec(html); m && m.index < to; m = re.exec(html)) {
    const tag = m[1].toLowerCase();
    const end = closeOf(html, m.index, tag);
    if (end < 0 || end > to) break;
    const open = m.index + m[0].length;
    const closeStart = end - `</${tag}>`.length;
    const innerHtml = html.slice(open, closeStart);
    // Skip pure container divs that wrap other block elements; recurse into them instead.
    if (tag === "div" && /<(?:p|div|ul|ol|li)\b/i.test(innerHtml)) {
      out.push(...genericBlockBullets(html, open, closeStart));
    } else {
      const text = htmlText(innerHtml);
      if (text) {
        out.push({
          start: m.index,
          end,
          inner: /** @type {[number, number]} */ ([open, closeStart]),
          text,
          field: "text",
        });
      }
    }
    re.lastIndex = end;
  }
  return out;
}

function dedupeNonOverlapping(bullets) {
  const sorted = [...bullets].sort((a, b) => a.start - b.start || b.end - a.end);
  const kept = [];
  let cursor = -1;
  for (const b of sorted) {
    if (b.start < cursor) continue;
    kept.push(b);
    cursor = b.end;
  }
  return kept;
}

function sectionKind(body) {
  for (const [cls, kind] of KIND_BY_CLASS) {
    if (new RegExp(`class="(?:[^"]*\\s)?${cls}(?:\\s|")`).test(body)) return kind;
  }
  return "other";
}

function extractLabelSpan(html, entryOpen, entryEnd, cls) {
  const slice = html.slice(entryOpen, entryEnd);
  const labelRe = new RegExp(`class="${ENTRY_LABEL_CLASS[cls]}"[^>]*>([\\s\\S]*?)</`);
  const labelMatch = labelRe.exec(slice);
  if (!labelMatch) {
    return { label: htmlText(slice).slice(0, 80), labelInner: undefined, labelMatch: null };
  }
  const openTagEnd = entryOpen + labelMatch.index + labelMatch[0].indexOf(">") + 1;
  const rawSegment = labelMatch[1];
  // If project-title wraps the name in an <a> tag, target the inner text of the <a> so editing keeps href intact.
  const anchorMatch = /^\s*<a\b[^>]*>([^<]*)/i.exec(rawSegment);
  if (anchorMatch) {
    const anchorOpenEnd = openTagEnd + anchorMatch[0].indexOf(">") + 1;
    const anchorText = anchorMatch[1];
    return {
      label: htmlText(anchorText),
      labelInner: /** @type {[number, number]} */ ([anchorOpenEnd, anchorOpenEnd + anchorText.length]),
      labelMatch,
    };
  }
  const rawInner = rawSegment.split("<")[0];
  return {
    label: htmlText(rawInner),
    labelInner: /** @type {[number, number]} */ ([openTagEnd, openTagEnd + rawInner.length]),
    labelMatch,
  };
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
      const t = elementsWithClassAnyTag(html, el.open, el.end, ["div", "p"], "summary-text")[0];
      if (t) {
        const inner = /** @type {[number, number]} */ (innerOf(t, t.tag));
        items = [{
          id: `${id}i0`,
          kind: "text",
          label: title,
          start: t.start,
          end: t.end,
          bullets: [{ id: `${id}i0b0`, start: t.start, end: t.end, inner, text: htmlText(html.slice(...inner)), field: "text" }],
        }];
      }
    } else if (kind === "competencies") {
      items = elementsWithClass(html, el.open, el.end, "span", "competency-tag")
        .concat(elementsWithClass(html, el.open, el.end, "span", "competency-item"))
        .sort((a, b) => a.start - b.start)
        .map((t, k) => {
          const labelInner = /** @type {[number, number]} */ (innerOf(t, "span"));
          return { id: `${id}i${k}`, kind: "tag", label: htmlText(html.slice(...labelInner)), labelInner, start: t.start, end: t.end, bullets: [] };
        });
    } else if (kind === "interests") {
      const t = elementsWithClassAnyTag(html, el.open, el.end, ["div", "p", "span"], "interests-line")[0];
      if (t) {
        const inner = /** @type {[number, number]} */ (innerOf(t, t.tag));
        items = [{
          id: `${id}i0`,
          kind: "text",
          label: title,
          start: t.start,
          end: t.end,
          bullets: [{ id: `${id}i0b0`, start: t.start, end: t.end, inner, text: htmlText(html.slice(...inner)), field: "text" }],
        }];
      }
    } else {
      const cls = ENTRY_CLASSES.find((c) => new RegExp(`class="(?:[^"]*\\s)?${c}(?:\\s|")`).test(body));
      if (cls) {
        items = elementsWithClass(html, el.open, el.end, "div", cls).map((e, k) => {
          const itemId = `${id}i${k}`;
          const slice = html.slice(e.open, e.end);
          const { label, labelInner, labelMatch } = extractLabelSpan(html, e.open, e.end, cls);
          const closeEnd = e.end - 6;
          /** @type {Bullet[]} */
          let collected = [];

          if (cls === "skill-item") {
            const liBullets = bulletsIn(html, e.open, e.end, itemId);
            if (liBullets.length) {
              collected = liBullets;
            } else {
              const catClose = labelMatch ? slice.indexOf("</span>", labelMatch.index) : -1;
              const textStart = catClose >= 0 ? e.open + catClose + 7 : e.open;
              const skillText = htmlText(html.slice(textStart, closeEnd));
              if (skillText || catClose >= 0) {
                collected = [{ id: `${itemId}b0`, start: textStart, end: closeEnd, inner: [textStart, closeEnd], text: skillText, field: "skills" }];
              }
            }
          } else {
            const specs = ENTRY_FIELD_SPECS[cls] ?? [];
            for (const spec of specs) {
              const matches = elementsWithClassAnyTag(html, e.open, e.end, spec.tags, spec.cls);
              for (const x of matches) {
                const inner = /** @type {[number, number]} */ (innerOf(x, x.tag));
                const text = htmlText(html.slice(...inner));
                if (!text && !spec.keepEmpty) continue;
                collected.push({
                  id: `${itemId}b${collected.length}`,
                  start: x.start,
                  end: x.end,
                  inner,
                  text,
                  field: spec.field,
                });
              }
            }
            for (const b of bulletsIn(html, e.open, e.end, itemId)) {
              collected.push(b);
            }
          }

          const bullets = dedupeNonOverlapping(collected).map((b, bi) => ({
            ...b,
            id: `${itemId}b${bi}`,
          }));
          return { id: itemId, kind: "entry", label: label.replace(/:$/, ""), labelInner, start: e.start, end: e.end, bullets };
        });
      } else {
        // Generic / custom / fallback section: show whatever text, <p>, <div>, or <li> lives in the body as-is.
        const bodyStart = titleEl ? titleEl.end : el.open;
        const bodyEnd = el.end - 6;
        if (bodyStart < bodyEnd) {
          const itemId = `${id}i0`;
          const liBullets = bulletsIn(html, bodyStart, bodyEnd, itemId);
          let rawBullets = liBullets;
          if (!rawBullets.length) {
            rawBullets = genericBlockBullets(html, bodyStart, bodyEnd);
          }
          if (!rawBullets.length) {
            const plain = htmlText(html.slice(bodyStart, bodyEnd));
            if (plain) {
              rawBullets = [{
                start: bodyStart,
                end: bodyEnd,
                inner: /** @type {[number, number]} */ ([bodyStart, bodyEnd]),
                text: plain,
                field: "text",
              }];
            }
          }
          const bullets = dedupeNonOverlapping(rawBullets).map((b, bi) => ({
            ...b,
            id: `${itemId}b${bi}`,
          }));
          if (bullets.length) {
            items = [{ id: itemId, kind: "text", label: title, start: bodyStart, end: bodyEnd, bullets }];
          }
        }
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
 * Apply an item label replacement safely even when earlier bullets changed length
 * (for example, ATS experience templates where .job-role appears before .job-company).
 */
function renderItemWithLabel(html, item, nextLabel, orderedChildren, hidden, renderChild) {
  const labelRange = item.labelInner;
  const canInlineLabel =
    nextLabel !== undefined &&
    labelRange &&
    labelRange[0] >= item.start &&
    labelRange[1] <= item.end &&
    !item.bullets.some((b) => b.start < labelRange[1] && b.end > labelRange[0]);

  if (!canInlineLabel) {
    const rendered = renderRange(html, item.start, item.end, item.bullets, orderedChildren, hidden, renderChild);
    if (nextLabel === undefined || !labelRange || labelRange[0] < item.start || labelRange[1] > item.end) return rendered;
    const [ls, le] = labelRange;
    const keepColon = html.slice(ls, le).trimEnd().endsWith(":");
    const replacement = escapeHtml(nextLabel) + (keepColon ? ":" : "");
    return rendered.slice(0, ls - item.start) + replacement + rendered.slice(le - item.start);
  }

  const [ls, le] = labelRange;
  const keepColon = html.slice(ls, le).trimEnd().endsWith(":");
  const replacement = escapeHtml(nextLabel) + (keepColon ? ":" : "");
  const labelToken = { id: "__label__", start: ls, end: le, __isLabel: true };
  const slots = [...item.bullets, labelToken].sort((a, b) => a.start - b.start);
  const gaps = slots.slice(1).map((s, k) => html.slice(slots[k].end, s.start));
  const beforeLabelIds = new Set(item.bullets.filter((b) => b.end <= ls).map((b) => b.id));
  const visibleOrdered = orderedChildren.filter((c) => !hidden.has(c.id));
  const isBefore = (c) => ("start" in c ? beforeLabelIds.has(c.id) : false);
  // Keep added/restored items after the label so they sit with the body.
  const orderedWithLabel = [
    ...visibleOrdered.filter((c) => isBefore(c)),
    labelToken,
    ...visibleOrdered.filter((c) => !isBefore(c)),
  ];
  let out = html.slice(item.start, slots[0].start);
  orderedWithLabel.forEach((c, k) => {
    out += "__isLabel" in c ? replacement : renderChild(c);
    if (k < orderedWithLabel.length - 1) out += gaps[Math.min(k, gaps.length - 1)] ?? "\n    ";
  });
  return out + html.slice(slots[slots.length - 1].end, item.end);
}

/**
 * @param {BlockTree} tree
 * @param {BlockView} view
 * @param {{added?: Record<string, AddedBullet[]>, customSections?: CustomSectionInput[], header?: CvHeader}} [extra] new bullets for an entry, by item id;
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
  const renderItem = (item) => {
    const nextLabel = view.itemLabels?.[item.id];
    if (!item.bullets.length) {
      const chunk = html.slice(item.start, item.end);
      if (nextLabel === undefined || !item.labelInner) return chunk;
      const [ls, le] = item.labelInner;
      if (ls < item.start || le > item.end) return chunk;
      const keepColon = html.slice(ls, le).trimEnd().endsWith(":");
      return chunk.slice(0, ls - item.start) + escapeHtml(nextLabel) + (keepColon ? ":" : "") + chunk.slice(le - item.start);
    }
    const added = (extra.added?.[item.id] ?? []).filter((a) => a.text.trim());
    const itemHtml = html.slice(item.start, item.end);
    const isSkillItem = /class="(?:[^"]*\s)?skill-item(?:\s|")/.test(itemHtml);
    if (!added.length) {
      return renderItemWithLabel(html, item, nextLabel, arrange(item.bullets, view.order[item.id]), view.hidden, renderBullet);
    }
    if (isSkillItem) {
      const rendered = renderItemWithLabel(html, item, nextLabel, arrange(item.bullets, view.order[item.id]), view.hidden, renderBullet);
      const closeIdx = rendered.lastIndexOf("</div>");
      const extraText = added.map((a) => escapeHtml(a.text)).join(", ");
      return closeIdx >= 0
        ? rendered.slice(0, closeIdx) + (rendered.slice(0, closeIdx).trimEnd().endsWith(">") ? "" : ", ") + extraText + rendered.slice(closeIdx)
        : rendered + ", " + extraText;
    }
    const isSummary = item.kind === "text";
    const liSample = item.bullets.find((b) => !b.field || b.field === "bullet");
    const isProject = /class="(?:[^"]*\s)?project(?:\s|")/.test(itemHtml);
    const isEdu = /class="(?:[^"]*\s)?edu-item(?:\s|")/.test(itemHtml);
    let openTag;
    let closeTag;
    if (isSummary) {
      openTag = '<p class="summary-text">';
      closeTag = "</p>";
    } else if (liSample) {
      openTag = html.slice(liSample.start, liSample.inner[0]);
      closeTag = "</li>";
    } else if (isProject) {
      openTag = '<div class="project-desc">';
      closeTag = "</div>";
    } else if (isEdu) {
      openTag = '<div class="edu-desc">';
      closeTag = "</div>";
    } else {
      openTag = "<li>";
      closeTag = "</li>";
    }
    const fresh = added.map((a) => ({ id: a.id, markup: `${openTag}${escapeHtml(a.text)}${closeTag}` }));
    /** @type {(Bullet | {id: string, markup: string})[]} */
    const all = [...item.bullets, ...fresh];
    return renderItemWithLabel(
      html,
      item,
      nextLabel,
      arrange(all, view.order[item.id]),
      view.hidden,
      (c) => ("markup" in c ? c.markup : renderBullet(c)),
    );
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
  return extra.header ? applyHeaderEdit(out, extra.header) : out;
}


/**
 * @typedef {{id: string, label: string, href: string}} CvHeaderContact
 * @typedef {{name: string, title: string, contacts: CvHeaderContact[]}} CvHeader
 */

const HEADER_RE = /(<header\b[^>]*>)([\s\S]*?)(<\/header>)/i;
const HEADER_H1_RE = /(<h1\b[^>]*>)([\s\S]*?)(<\/h1>)/i;
const HEADER_SUB_RE = /(<(?:div|p)\b[^>]*class="[^"]*(?:header-subtitle|subtitle|headline|tagline|\brole\b|\btitle\b)[^"]*"[^>]*>)([\s\S]*?)(<\/(?:div|p)>)/i;
const CONTACT_ROW_RE = /(<div\b[^>]*class="(?:[^"]*\s)?contact-row(?:\s[^"]*)?"[^>]*>)([\s\S]*?)(<\/div>)/i;

function unescapeAttr(s) {
  return String(s ?? "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function safeHeaderHref(url) {
  const trimmed = String(url ?? "").trim();
  if (!trimmed) return "";
  if (!/^(?:https?:\/\/|mailto:|tel:)/i.test(trimmed)) return "";
  return trimmed.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Parse the editable CV header (name, subtitle/headline, and contact/link row).
 * @param {string} html
 * @returns {CvHeader}
 */
export function parseCvHeader(html) {
  const src = String(html ?? "");
  const hMatch = src.match(HEADER_RE);
  const scope = hMatch ? hMatch[2] : src;
  const nameMatch = scope.match(HEADER_H1_RE);
  const subMatch = scope.match(HEADER_SUB_RE);
  const rowMatch = scope.match(CONTACT_ROW_RE);
  /** @type {CvHeaderContact[]} */
  const contacts = [];
  if (rowMatch) {
    const inner = rowMatch[2];
    const itemRe = /<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>|<span\b[^>]*>([\s\S]*?)<\/span>/gi;
    let m;
    let idx = 0;
    while ((m = itemRe.exec(inner)) !== null) {
      if (m[1] !== undefined) {
        const label = htmlText(m[2]).trim();
        const href = unescapeAttr(m[1]).trim();
        if (label) contacts.push({ id: `c${idx++}`, label, href });
      } else if (m[3] !== undefined) {
        const label = htmlText(m[3]).trim();
        if (label) contacts.push({ id: `c${idx++}`, label, href: "" });
      }
    }
  }
  return {
    name: nameMatch ? htmlText(nameMatch[2]).trim() : "",
    title: subMatch ? htmlText(subMatch[2]).trim() : "",
    contacts,
  };
}

/**
 * Rewrite the CV header block in-place when header edits exist.
 * @param {string} html
 * @param {CvHeader | undefined} header
 * @returns {string}
 */
export function applyHeaderEdit(html, header) {
  if (typeof html !== "string" || !header || typeof header !== "object") return html;
  const patchScope = (scope) => {
    let next = scope;
    if (typeof header.name === "string" && header.name.trim()) {
      next = next.replace(HEADER_H1_RE, (_, open, _inner, close) => `${open}${escapeHtml(header.name.trim())}${close}`);
    }
    if (typeof header.title === "string") {
      const trimmedTitle = header.title.trim();
      if (HEADER_SUB_RE.test(next)) {
        next = next.replace(HEADER_SUB_RE, (_, open, _inner, close) =>
          trimmedTitle ? `${open}${escapeHtml(trimmedTitle)}${close}` : "",
        );
      } else if (trimmedTitle && HEADER_H1_RE.test(next)) {
        next = next.replace(HEADER_H1_RE, (full) => `${full}\n    <div class="header-subtitle">${escapeHtml(trimmedTitle)}</div>`);
      }
    }
    if (Array.isArray(header.contacts) && CONTACT_ROW_RE.test(next)) {
      const rendered = header.contacts
        .filter((c) => c && typeof c.label === "string" && c.label.trim())
        .map((c) => {
          const label = escapeHtml(c.label.trim());
          const href = safeHeaderHref(c.href);
          return href ? `<a href="${href}">${label}</a>` : `<span>${label}</span>`;
        });
      next = next.replace(CONTACT_ROW_RE, (_, open, _inner, close) => `${open}\n      ${rendered.join("\n      ")}\n    ${close}`);
    }
    return next;
  };
  if (HEADER_RE.test(html)) {
    return html.replace(HEADER_RE, (_, open, inner, close) => `${open}${patchScope(inner)}${close}`);
  }
  return patchScope(html);
}
