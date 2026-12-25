/**
 * Configurable job description normalizer for Career-Ops webhooks.
 * Splits raw description strings into structured `sections` + `items`
 * matching the `job_application_sections` and `job_application_section_items`
 * schema without false-positive splits on generic words mid-sentence.
 */

export const DEFAULT_NORMALIZER_CONFIG = {
  mode: "strict_heading", // "strict_heading" | "single_description" | "off"
  bulletDelimiters: ["•", "\n- ", "\n* ", "\n· "],
  applicationTriggers: [":", "•", "\n", "Send ", "Kirim ", "Email", "Submit ", "Apply ", "WhatsApp", "WA"],
  headings: [
    {
      sectionType: "TEXT",
      itemType: "UNORDERED_LIST",
      title: "Job Description",
      aliases: ["Jobdesk", "Deskripsi Pekerjaan", "Job Description", "Tanggung Jawab", "Responsibilities", "Tugas"],
    },
    {
      sectionType: "TEXT",
      itemType: "UNORDERED_LIST",
      title: "Requirements",
      aliases: ["Kualifikasi", "Persyaratan", "Requirements", "Qualifications", "Syarat"],
    },
    {
      sectionType: "TEXT",
      itemType: "UNORDERED_LIST",
      title: "Benefits",
      aliases: ["Benefit", "Fasilitas", "Benefits", "Keuntungan"],
    },
    {
      sectionType: "TEXT",
      itemType: "PARAGRAPH",
      title: "Notes",
      aliases: ["Penempatan", "Lokasi Kerja", "Placement", "Work Location", "Notes", "Catatan"],
    },
    {
      sectionType: "CALLOUT",
      itemType: "PARAGRAPH",
      title: "How to Apply",
      aliases: ["Cara Melamar", "Cara melamar", "How to Apply", "How to apply"],
    },
  ],
  fallbackSection: {
    sectionType: "TEXT",
    itemType: "PARAGRAPH",
    title: "Job Description",
  },
};

const ALLOWED_MODES = new Set(["strict_heading", "single_description", "off"]);

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanStringList(input, fallback, { maxItems = 20, maxLen = 60 } = {}) {
  if (!Array.isArray(input)) return [...fallback];
  const out = [];
  const seen = new Set();
  for (const raw of input) {
    const str = String(raw ?? "");
    const trimmed = str === "\n" ? "\n" : str.trim();
    if (!trimmed && str !== "\n- " && str !== "\n* " && str !== "\n· ") continue;
    const bounded = (str.startsWith("\n") ? str : trimmed).slice(0, maxLen);
    if (!bounded || seen.has(bounded)) continue;
    seen.add(bounded);
    out.push(bounded);
    if (out.length >= maxItems) break;
  }
  return out.length > 0 ? out : [...fallback];
}

function sanitizeTypeCode(raw, fallback) {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .slice(0, 64);
  return cleaned || fallback;
}

function cleanHeadings(input) {
  if (!Array.isArray(input) || input.length === 0) {
    return DEFAULT_NORMALIZER_CONFIG.headings.map((h) => ({
      sectionType: h.sectionType,
      itemType: h.itemType,
      title: h.title,
      aliases: [...h.aliases],
    }));
  }
  const out = [];
  for (const raw of input.slice(0, 20)) {
    if (!raw || typeof raw !== "object") continue;
    const sectionType = sanitizeTypeCode(raw.sectionType || raw.section_type, "TEXT");
    const itemTypeRaw = raw.itemType || raw.item_type;
    const itemType = itemTypeRaw ? sanitizeTypeCode(itemTypeRaw, "UNORDERED_LIST") : undefined;
    const title = String(raw.title || sectionType).trim().slice(0, 100);
    const aliases = cleanStringList(raw.aliases, title ? [title] : [], { maxItems: 20, maxLen: 80 });
    if (!sectionType || !title || aliases.length === 0) continue;
    out.push(itemType ? { sectionType, itemType, title, aliases } : { sectionType, title, aliases });
  }
  return out.length > 0 ? out : DEFAULT_NORMALIZER_CONFIG.headings;
}

/**
 * Sanitize and merge user-provided normalizer settings with defaults.
 *
 * @param {unknown} raw
 * @returns {typeof DEFAULT_NORMALIZER_CONFIG}
 */
export function normalizeNormalizerConfig(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const mode = ALLOWED_MODES.has(String(src.mode)) ? String(src.mode) : DEFAULT_NORMALIZER_CONFIG.mode;
  const fallbackRaw = src.fallbackSection && typeof src.fallbackSection === "object" ? src.fallbackSection : {};
  const fallbackType = sanitizeTypeCode(
    fallbackRaw.sectionType || fallbackRaw.section_type,
    DEFAULT_NORMALIZER_CONFIG.fallbackSection.sectionType
  );
  const fallbackTitle = String(fallbackRaw.title || DEFAULT_NORMALIZER_CONFIG.fallbackSection.title)
    .trim()
    .slice(0, 100) || "Deskripsi Pekerjaan";

  return {
    mode,
    bulletDelimiters: cleanStringList(src.bulletDelimiters, DEFAULT_NORMALIZER_CONFIG.bulletDelimiters, {
      maxItems: 12,
      maxLen: 16,
    }),
    applicationTriggers: cleanStringList(src.applicationTriggers, DEFAULT_NORMALIZER_CONFIG.applicationTriggers, {
      maxItems: 24,
      maxLen: 32,
    }),
    headings: cleanHeadings(src.headings),
    fallbackSection: {
      sectionType: fallbackType,
      title: fallbackTitle,
    },
  };
}

function buildHeadingLookup(headings) {
  const map = new Map();
  const aliases = [];
  for (const h of headings) {
    for (const alias of h.aliases) {
      const key = alias.toLowerCase().trim();
      if (!key || map.has(key)) continue;
      map.set(key, h);
      aliases.push(alias.trim());
    }
  }
  // Longer aliases first to avoid partial prefix matches.
  aliases.sort((a, b) => b.length - a.length);
  return { map, aliases };
}

function buildTriggerAlternation(triggers) {
  return triggers.map((t) => {
    const escaped = escapeRegExp(t);
    return /^[a-z0-9]+$/i.test(t) ? `${escaped}\\b` : escaped;
  }).join("|");
}

function splitContentIntoItems(rawContent, bulletDelimiters, preferredItemType) {
  const cleaned = String(rawContent || "")
    .replace(/^[\s:•·\-–—]+/, "")
    .trim();
  if (!cleaned) return [];

  const matchedDelimiter = bulletDelimiters.find((d) => d && cleaned.includes(d));
  if (matchedDelimiter) {
    const parts = cleaned
      .split(matchedDelimiter)
      .map((part) => part.replace(/^[\s:•·\-–—]+/, "").trim())
      .filter(Boolean);
    if (parts.length > 0) {
      const listItemType = preferredItemType && preferredItemType !== "PARAGRAPH"
        ? preferredItemType
        : "UNORDERED_LIST";
      return parts.map((content, idx) => ({
        item_type: listItemType,
        content: content.slice(0, 2000),
        display_order: idx + 1,
      }));
    }
  }

  return [
    {
      item_type: preferredItemType || "PARAGRAPH",
      content: cleaned.slice(0, 4000),
      display_order: 1,
    },
  ];
}

function buildFallbackSection(text, config) {
  const items = splitContentIntoItems(text, config.bulletDelimiters);
  if (items.length === 0) return [];
  return [
    {
      section_type: config.fallbackSection.sectionType,
      title: config.fallbackSection.title,
      visibility: 1,
      display_order: 1,
      items,
    },
  ];
}

/**
 * Normalize a raw job description into `sections` + `items`.
 *
 * @param {string} description
 * @param {unknown} [rawConfig]
 * @returns {Array<{ section_type: string, title: string, visibility: number, display_order: number, items: Array<{ item_type: string, content: string, display_order: number }> }>}
 */
export function normalizeDescriptionToSections(description, rawConfig) {
  const config = normalizeNormalizerConfig(rawConfig);
  if (config.mode === "off") return [];

  const text = String(description ?? "").trim();
  if (!text) return [];

  if (config.mode === "single_description") {
    return buildFallbackSection(text, config);
  }

  const { map, aliases } = buildHeadingLookup(config.headings);
  if (aliases.length === 0) return buildFallbackSection(text, config);

  const headingUnion = aliases.map(escapeRegExp).join("|");
  const triggerUnion = buildTriggerAlternation(config.applicationTriggers);
  const regex = triggerUnion
    ? new RegExp(`(?:^|\\s+)(${headingUnion})(?=\\s*(?:${triggerUnion}))`, "gi")
    : new RegExp(`(?:^|\\s+)(${headingUnion})(?=\\s*(?::|•|\\n))`, "gi");

  const matches = [];
  let match;
  while ((match = regex.exec(text)) !== null) {
    const matchedHeading = match[1];
    const headingStart = match.index + match[0].length - matchedHeading.length;
    const contentStart = match.index + match[0].length;
    const def = map.get(matchedHeading.toLowerCase());
    if (!def) continue;
    matches.push({
      headingStart,
      contentStart,
      matchedHeading,
      sectionType: def.sectionType,
      itemType: def.itemType,
      title: def.title || matchedHeading,
    });
  }

  if (matches.length === 0) {
    return buildFallbackSection(text, config);
  }

  const sections = [];
  const leadingText = text.slice(0, matches[0].headingStart).trim();
  if (leadingText) {
    const leadItems = splitContentIntoItems(leadingText, config.bulletDelimiters);
    if (leadItems.length > 0) {
      sections.push({
        section_type: config.fallbackSection.sectionType,
        title: config.fallbackSection.title,
        visibility: 1,
        display_order: sections.length + 1,
        items: leadItems,
      });
    }
  }

  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].headingStart : text.length;
    const rawSlice = text.slice(current.contentStart, nextStart);
    const items = splitContentIntoItems(rawSlice, config.bulletDelimiters);
    if (items.length === 0) continue;
    sections.push({
      section_type: current.sectionType,
      title: current.title,
      visibility: 1,
      display_order: sections.length + 1,
      items,
    });
  }

  return sections.length > 0 ? sections : buildFallbackSection(text, config);
}
