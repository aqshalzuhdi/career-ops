import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_CV_TEMPLATE = "templates/cv-template.html";
const DEFAULT_COVER_TEMPLATE = "templates/cover-letter-template.html";

export function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function safeHref(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  if (!/^(?:https?:\/\/|mailto:|tel:)/i.test(trimmed)) return "";
  if (/[\s"'<>]/.test(trimmed)) return "";
  return escapeHtml(trimmed);
}

function normalizeOverrideName(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s || s.toLowerCase() === "default") return undefined;
  return s;
}

function isInside(dir, file) {
  const rel = path.relative(dir, file);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function posixRelative(from, to) {
  return path.relative(from, to).split(path.sep).join("/");
}

function readProfileTemplateKey(profilePath, sectionKey) {
  try {
    if (!profilePath || !fs.existsSync(profilePath)) return "";
    const text = fs.readFileSync(profilePath, "utf8");
    const lines = text.split(/\r?\n/);
    let inSection = false;
    for (const raw of lines) {
      if (/^\s*#/.test(raw) || !raw.trim()) continue;
      const top = raw.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
      if (top) {
        inSection = top[1] === sectionKey;
        continue;
      }
      if (inSection) {
        const sub = raw.match(/^\s+template:\s*(.+?)\s*$/);
        if (sub) {
          return sub[1].replace(/^['"]|['"]$/g, "").trim();
        }
      }
    }
  } catch {}
  return "";
}

function resolveTemplateFileDirect(codeRoot, dataRoot, kind, overrideName) {
  const prefix = kind === "cover" ? "cover-letter-template" : "cv-template";
  const fallbackRel = kind === "cover" ? DEFAULT_COVER_TEMPLATE : DEFAULT_CV_TEMPLATE;
  const sectionKey = kind === "cover" ? "cover_letter" : "cv";
  const profilePath = dataRoot ? path.join(dataRoot, "config", "profile.yml") : "";
  const chosenRaw = normalizeOverrideName(overrideName) || readProfileTemplateKey(profilePath, sectionKey) || "standard";
  const chosen = String(chosenRaw)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "standard";
  const filename = chosen === "standard" ? `${prefix}.html` : `${prefix}.${chosen}.html`;
  const candidates = [];
  if (dataRoot) {
    candidates.push({ base: path.resolve(dataRoot), file: path.resolve(dataRoot, "templates", filename) });
    candidates.push({ base: path.resolve(dataRoot), file: path.resolve(dataRoot, "data", "templates", filename) });
  }
  candidates.push({ base: path.resolve(codeRoot), file: path.resolve(codeRoot, "templates", filename) });
  for (const c of candidates) {
    if (isInside(c.base, c.file) && fs.existsSync(c.file)) {
      return { absPath: c.file, relPath: posixRelative(c.base, c.file) };
    }
  }
  const sysFallback = path.resolve(codeRoot, fallbackRel);
  return { absPath: fs.existsSync(sysFallback) ? sysFallback : null, relPath: fallbackRel };
}

/**
 * Resolve CV ("cv") or Cover Letter ("cover") template honoring:
 * 1. Explicit override (ignoring empty / "default")
 * 2. User's active default template in config/profile.yml (`cv.template` or `cover_letter.template`)
 * 3. User layer dirs (`dataRoot/templates` and `dataRoot/data/templates`), then system `codeRoot/templates`
 * @param {string} coreRoot
 * @param {string} dataRoot
 * @param {string} [kind]
 * @param {string | null | undefined} [overrideName]
 */
export async function resolveTemplateByKind(coreRoot, dataRoot, kind = "cv", overrideName = undefined) {
  const normalizedKind = kind === "cover" || kind === "cover_letter" ? "cover" : "cv";
  const fallbackRel = normalizedKind === "cover" ? DEFAULT_COVER_TEMPLATE : DEFAULT_CV_TEMPLATE;
  const effOverride = normalizeOverrideName(overrideName);
  const direct = resolveTemplateFileDirect(coreRoot, dataRoot, normalizedKind, effOverride);
  try {
    const file = path.join(coreRoot, "cv-templates.mjs");
    const mod = await import(/* webpackIgnore: true */ pathToFileURL(file).href);
    if (typeof mod?.resolveTemplate === "function") {
      const profile = process.env.CAREER_OPS_PROFILE?.trim();
      const resolvedProfile = profile
        ? path.resolve(coreRoot, profile)
        : dataRoot
          ? path.join(dataRoot, "config", "profile.yml")
          : undefined;
      const userDirs = [];
      if (dataRoot) {
        userDirs.push(path.join(dataRoot, "templates"));
        userDirs.push(path.join(dataRoot, "data", "templates"));
      }
      for (const userDir of userDirs.length > 0 ? userDirs : [undefined]) {
        const abs = mod.resolveTemplate(normalizedKind, effOverride || null, {
          fallback: false,
          profilePath: resolvedProfile,
          ...(userDir ? { userDir } : {}),
        });
        if (typeof abs === "string" && abs && fs.existsSync(abs)) {
          const base = userDir && isInside(userDir, abs) ? dataRoot : coreRoot;
          return { absPath: abs, relPath: posixRelative(base, abs) || fallbackRel };
        }
      }
    }
  } catch {}
  return direct;
}

export function extractContactInfo(referenceCv, embeddedLinks = []) {
  const text = String(referenceCv || "");
  const links = Array.isArray(embeddedLinks) ? embeddedLinks.map((u) => String(u || "").trim()).filter(Boolean) : [];
  const allMdLinks = [...text.matchAll(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+|tel:[^\s)]+)\)/gi)]
    .map((m) => ({ label: m[1].trim(), url: m[2].trim() }));
  const allUrls = [...links, ...allMdLinks.map((m) => m.url)];

  let name = "";
  for (const raw of text.split(/\r?\n/).slice(0, 8)) {
    const l = raw.replace(/^#+\s*/, "").replace(/\*\*/g, "").trim();
    if (!l || /[:@|]|linkedin|github|portfolio|website|location|phone|email/i.test(l)) continue;
    if (l.length >= 3 && l.length <= 80) {
      name = l;
      break;
    }
  }

  const emailMatch =
    text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/) ||
    null;
  const email = emailMatch ? emailMatch[0] : "";
  const mailtoUrl = allUrls.find((u) => /^mailto:/i.test(u)) || (email ? `mailto:${email}` : "");

  const phoneMatch = text.match(/(?:\+?\d[\d\s\-()]{7,18}\d)/);
  const phone = phoneMatch ? phoneMatch[0].replace(/\s+/g, " ").trim() : "";
  const waUrl = allUrls.find((u) => /(?:wa\.me|api\.whatsapp\.com)/i.test(u)) || "";
  const phoneDigits = phone.replace(/[^\d]/g, "");
  const normalizedWaDigits = phoneDigits.startsWith("0") ? `62${phoneDigits.slice(1)}` : phoneDigits;
  const phoneUrl = waUrl || (normalizedWaDigits.length >= 9 ? `https://wa.me/${normalizedWaDigits}` : (phone ? `tel:${phoneDigits}` : ""));

  const linkedinUrl =
    allUrls.find((u) => /linkedin\.com\/in\//i.test(u)) ||
    ((text.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[a-zA-Z0-9_-]+/i) || [])[0] || "");
  const normLinkedin = linkedinUrl ? (/^https?:\/\//i.test(linkedinUrl) ? linkedinUrl : `https://${linkedinUrl}`) : "";
  const linkedinDisplay = normLinkedin ? normLinkedin.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/+$/, "") : "";

  const githubUrl =
    allUrls.find((u) => /github\.com\/[a-zA-Z0-9_-]+/i.test(u)) ||
    ((text.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[a-zA-Z0-9_-]+/i) || [])[0] || "");
  const normGithub = githubUrl ? (/^https?:\/\//i.test(githubUrl) ? githubUrl : `https://${githubUrl}`) : "";
  const githubDisplay = normGithub ? normGithub.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/+$/, "") : "";

  const websiteUrl =
    allUrls.find((u) =>
      /^https?:\/\//i.test(u) &&
      !/(?:wa\.me|api\.whatsapp\.com|linkedin\.com|github\.com|mailto:|tel:)/i.test(u),
    ) || "";
  const websiteDisplay = websiteUrl ? websiteUrl.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/+$/, "") : "";

  return {
    name,
    email,
    emailUrl: mailtoUrl,
    phone,
    phoneUrl,
    linkedinDisplay,
    linkedinUrl: normLinkedin,
    githubDisplay,
    githubUrl: normGithub,
    websiteDisplay,
    websiteUrl,
  };
}

export function buildContactLineHtml(info, separator = " | ") {
  const parts = [];
  if (info?.email) {
    const href = safeHref(info.emailUrl || `mailto:${info.email}`);
    parts.push(href ? `<a href="${href}">${escapeHtml(info.email)}</a>` : escapeHtml(info.email));
  }
  if (info?.phone) {
    const href = safeHref(info.phoneUrl);
    parts.push(href ? `<a href="${href}">${escapeHtml(info.phone)}</a>` : escapeHtml(info.phone));
  }
  if (info?.linkedinDisplay || info?.linkedinUrl) {
    const href = safeHref(info.linkedinUrl);
    const label = info.linkedinDisplay || info.linkedinUrl;
    parts.push(href ? `<a href="${href}">${escapeHtml(label)}</a>` : escapeHtml(label));
  }
  if (info?.githubDisplay || info?.githubUrl) {
    const href = safeHref(info.githubUrl);
    const label = info.githubDisplay || info.githubUrl;
    parts.push(href ? `<a href="${href}">${escapeHtml(label)}</a>` : escapeHtml(label));
  }
  if (info?.websiteDisplay || info?.websiteUrl) {
    const href = safeHref(info.websiteUrl);
    const label = info.websiteDisplay || info.websiteUrl;
    parts.push(href ? `<a href="${href}">${escapeHtml(label)}</a>` : escapeHtml(label));
  }
  return parts.join(separator);
}

/**
 * Compile Markdown inline syntax + auto-link bare contact URLs, emails, and phone numbers
 * (preserving https://wa.me/... from embeddedLinks / reference CV).
 * Never generates javascript:, data:, or vbscript: hrefs.
 * @param {string} rawText
 * @param {Record<string, any> | null | undefined} [contactInfo]
 */
export function renderInlineMarkdownWithLinks(rawText, contactInfo = null) {
  const placeholders = [];
  const hold = (html) => {
    const token = `\u0000LINK${placeholders.length}\u0000`;
    placeholders.push(html);
    return token;
  };

  let out = escapeHtml(rawText);

  // 1. Explicit Markdown links [label](url)
  out = out.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+|tel:[^\s)]+)\)/gi, (_, label, url) => {
    const href = safeHref(url.replace(/&amp;/g, "&"));
    if (!href) return label;
    return hold(`<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`);
  });

  // 2. Bare https:// or http:// URLs
  out = out.replace(/\b(https?:\/\/[^\s<>"')]+)/gi, (full) => {
    const href = safeHref(full.replace(/&amp;/g, "&"));
    if (!href) return full;
    return hold(`<a href="${href}" target="_blank" rel="noopener noreferrer">${full}</a>`);
  });

  // 3. Bare linkedin.com/in/... and github.com/...
  out = out.replace(/\b((?:www\.)?(?:linkedin\.com\/in\/|github\.com\/)[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*)/gi, (full) => {
    const clean = full.replace(/[.,;]+$/, "");
    const href = safeHref(`https://${clean.replace(/^www\./i, "")}`);
    if (!href) return full;
    return hold(`<a href="${href}" target="_blank" rel="noopener noreferrer">${clean}</a>`) + full.slice(clean.length);
  });

  // 4. Bare email addresses
  out = out.replace(/\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g, (full) => {
    const href = safeHref(`mailto:${full}`);
    return href ? hold(`<a href="${href}">${full}</a>`) : full;
  });

  // 5. Bare website domain matching reference CV website (e.g. asal.my.id)
  if (contactInfo?.websiteDisplay && contactInfo?.websiteUrl) {
    const dom = contactInfo.websiteDisplay.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const href = safeHref(contactInfo.websiteUrl);
    if (dom && href) {
      out = out.replace(new RegExp(`\\b(${dom})\\b`, "gi"), (full) =>
        hold(`<a href="${href}" target="_blank" rel="noopener noreferrer">${full}</a>`),
      );
    }
  }

  // 6. Bare phone number matching reference CV or Indonesian/intl mobile -> wa.me / tel:
  out = out.replace(/(\+\d[\d\s()-]{7,18}\d|\b08\d[\d\s-]{6,15}\d\b)/g, (full) => {
    const digitsCheck = full.replace(/[^\d]/g, "");
    if (digitsCheck.length < 9 || digitsCheck.length > 15) return full;
    const digits = full.replace(/[^\d]/g, "");
    const waDigits = digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
    const matchedRef =
      contactInfo?.phoneUrl &&
      contactInfo?.phone &&
      contactInfo.phone.replace(/[^\d]/g, "") === digits;
    const href = safeHref(matchedRef ? contactInfo.phoneUrl : `https://wa.me/${waDigits}`);
    return href ? hold(`<a href="${href}" target="_blank" rel="noopener noreferrer">${full}</a>`) : full;
  });

  // 7. Bold & italic
  out = out
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");

  // 8. Restore held <a> tags
  return out.replace(/\u0000LINK(\d+)\u0000/g, (_, idx) => placeholders[Number(idx)] || "");
}

export function extractTemplateStyleBlock(codeRoot, dataRoot, templateRel) {
  if (!templateRel) return "";
  const bases = [];
  if (dataRoot) {
    bases.push(path.resolve(dataRoot));
    bases.push(path.resolve(dataRoot, "data"));
  }
  bases.push(path.resolve(codeRoot));
  for (const base of bases) {
    const filePath = path.resolve(base, String(templateRel));
    if (!filePath.startsWith(base + path.sep)) continue;
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, "utf8");
      const matches = [...raw.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
      if (matches.length > 0) return matches.map((m) => m[1]).join("\n").trim();
    } catch {}
  }
  return "";
}

function localIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export async function renderCoverLetterTemplateHtml(params) {
  const {
    codeRoot,
    dataRoot,
    templateOverride,
    markdown,
    company = "",
    role = "",
    referenceCv = "",
    embeddedLinks = [],
    candidateName = "",
  } = params;

  const resolved = await resolveTemplateByKind(codeRoot, dataRoot, "cover", templateOverride);
  const info = extractContactInfo(referenceCv, embeddedLinks);
  const finalName = String(candidateName || info.name || "Candidate").trim();
  const contactHtml = buildContactLineHtml(info, " | ");

  const paras = String(markdown || "")
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const opening = paras[0] ? renderInlineMarkdownWithLinks(paras[0], info) : "";
  const restHtml = paras
    .slice(1)
    .map((x) => `<p>${renderInlineMarkdownWithLinks(x, info).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
  const roleTitle = [role, company].filter(Boolean).join(" - ") || "Application";
  const recipientBlock = company ? `<div class="recipient">Hiring Team, ${escapeHtml(company)}</div>` : "";

  if (!resolved.absPath || !fs.existsSync(resolved.absPath)) {
    return {
      templateUsed: resolved.relPath,
      html: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(finalName)}</title><style>body{font-family:Arial,sans-serif;font-size:10pt;line-height:1.45;color:#1a1a1a;margin:0.6in;}a{color:#1a56a0;text-decoration:none;}.name{font-weight:700;font-size:14pt;}.contact{font-size:9pt;color:#666;margin-bottom:8pt;}.role-title{font-weight:700;font-size:11pt;margin:10pt 0 2pt;}.dateline{font-size:9pt;color:#666;margin-bottom:12pt;}p{margin:0 0 8pt;}</style></head><body><div class="name">${escapeHtml(finalName)}</div><div class="contact">${contactHtml}</div><hr><div class="role-title">Cover Letter: ${escapeHtml(roleTitle)}</div><div class="dateline">${localIsoDate()}</div>${recipientBlock}<p>${opening}</p>${restHtml}</body></html>`,
    };
  }

  let tpl = fs.readFileSync(resolved.absPath, "utf8");
  tpl = tpl
    .replace(/\{\{NAME\}\}/g, escapeHtml(finalName))
    .replace(/\{\{CONTACT_LINE\}\}/g, contactHtml)
    .replace(/\{\{CREDENTIALS_BLOCK\}\}/g, "")
    .replace(/\{\{ROLE_TITLE\}\}/g, escapeHtml(roleTitle))
    .replace(/\{\{DATELINE\}\}/g, escapeHtml(localIsoDate()))
    .replace(/\{\{RECIPIENT_BLOCK\}\}/g, recipientBlock)
    .replace(/\{\{GREETING_BLOCK\}\}/g, "")
    .replace(/\{\{OPENING\}\}/g, opening)
    .replace(/<p>\{\{PROFILE_INTRO\}\}<\/p>/g, restHtml)
    .replace(/\{\{PROFILE_INTRO\}\}/g, "")
    .replace(/\{\{ACHIEVEMENTS_BLOCK\}\}/g, "")
    .replace(/\{\{PROBLEMS_BLOCK\}\}/g, "")
    .replace(/\{\{CLOSING_BLOCK\}\}/g, "")
    .replace(/\{\{LANGUAGE_CLOSING_BLOCK\}\}/g, "")
    .replace(/\{\{SIGNATURE_BLOCK\}\}/g, "")
    .replace(/\{\{FOOTNOTES_BLOCK\}\}/g, "");

  return { templateUsed: resolved.relPath, html: tpl };
}
