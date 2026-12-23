import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { cvTemplateAbsolute } from "./run-prompts.mjs";
import { atsPdfPath } from "./apply/ats-pdf.mjs";
import * as yaml from "js-yaml";
import { getProfilePath } from "./core/profile-path.mjs";
import { PAGE_FORMATS } from "./page-formats.mjs";

async function loadCore(coreRoot, fileName) {
  const href = pathToFileURL(path.join(coreRoot, fileName)).href;
  return import(/* webpackIgnore: true */ href);
}

const sharedPdfPaths = new Map();

/**
 * Runs that publish the same HTML path take turns. The next run waits until
 * the earlier one has finished writing that path and the PDF beside it.
 *
 * @template T
 * @param {string} key
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export function withSharedPdfPath(key, fn) {
  const previous = sharedPdfPaths.get(key) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  const settled = run.then(() => {}, () => {});
  sharedPdfPaths.set(key, settled);
  settled.then(() => {
    if (sharedPdfPaths.get(key) === settled) sharedPdfPaths.delete(key);
  });
  return run;
}

/**
 * @param {string} htmlPath
 */
function runScratch(htmlPath) {
  const dir = path.join(path.dirname(htmlPath), `run-${randomUUID()}`);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, "cv");
  return {
    dir,
    json: `${base}.payload.json`,
    html: `${base}.html`,
    atsJson: `${base}.ats.json`,
    atsHtml: `${base}.ats.html`,
  };
}

function runNode(dataRoot, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: dataRoot,
      windowsHide: true,
      env: { ...process.env, CAREER_OPS_ROOT: dataRoot },
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill(), 30_000);
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, stdout, stderr: stderr.trim() });
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ ok: false, stdout, stderr: err.message });
    });
  });
}

/**
 * @param {unknown} experience
 * @param {(period: string) => {year: number, month: number|null}|null} parseExperienceStart
 */
export function restoreNewestFirst(experience, parseExperienceStart) {
  if (!Array.isArray(experience)) return { experience, reordered: false };
  const starts = experience.map((entry) => {
    if (!entry || typeof entry !== "object") return null;
    return parseExperienceStart(String(entry.dates ?? ""));
  });
  const indexes = [];
  for (let i = 0; i < experience.length; i++) {
    if (starts[i]?.year) indexes.push(i);
  }
  let inverted = false;
  for (let i = 1; i < indexes.length; i++) {
    if (compareStart(starts[indexes[i - 1]], starts[indexes[i]]) < 0) inverted = true;
  }
  if (!inverted) return { experience, reordered: false };
  const sorted = indexes
    .map((index) => ({ entry: experience[index], start: starts[index] }))
    .sort((a, b) => compareStart(b.start, a.start));
  const next = experience.slice();
  indexes.forEach((slot, i) => { next[slot] = sorted[i].entry; });
  return { experience: next, reordered: true };
}

function compareStart(a, b) {
  if (a.year !== b.year) return a.year - b.year;
  if (a.month == null || b.month == null) return 0;
  return a.month - b.month;
}

function titleWarnings(check, payload, cvMd) {
  const cvEntries = check.parseCvExperience(cvMd);
  let tailored;
  try {
    tailored = check.parseTailoredExperience(payload);
  } catch (err) {
    return { ok: false, error: err.message };
  }
  const result = check.checkTitles(cvEntries, tailored);
  const warnings = [];
  const unverified = check.diagnoseUnverified(cvEntries, tailored, result);
  if (unverified?.message) warnings.push(unverified.message);
  for (const mismatch of result.mismatches) {
    warnings.push(`Title mismatch for ${mismatch.company} (${mismatch.dates}): cv.md says "${mismatch.cvTitle}", tailored CV says "${mismatch.tailoredTitle}".`);
  }
  for (const group of result.ambiguous) {
    warnings.push(`Title check could not pair ${group.company} (${group.dates}) because more than one title shares that company and those dates.`);
  }
  for (const entry of result.unmatchedTailored) {
    warnings.push(`Unmatched entry: ${entry.company} (${entry.dates}) could not be paired to a cv.md entry, so its title was not checked.`);
  }
  return { ok: true, warnings };
}

function structureWarnings(structure) {
  if (structure.verdict === "warn") {
    return [...structure.orderViolations, ...structure.descriptorViolations].map(String);
  }
  if (structure.verdict === "unverified") {
    return [structure.reason === "no-match"
      ? "Structure check did not run. No experience entry matched cv.md."
      : "Structure check did not run. cv.md experience could not be compared."];
  }
  return [];
}

/**
 * @param {object} args
 * @param {object} args.envelope
 * @param {string} args.coreRoot
 * @param {string} args.dataRoot
 * @param {string} [args.cvTemplate]
 * @param {string|null} [args.userTemplatesDir]
 * @param {string} [args.reportFile]
 * @param {string} args.htmlPath
 * @param {string} args.finalPdf
 * @param {boolean} [args.ats]
 * @param {string} [args.sourceCv]
 * @param {string[]} [args.embeddedLinks]
 * @returns {Promise<{ok: true, html: string, warnings: string[], ats: {html: string, finalPdf: string}|null, scratchDir?: string} | {ok: false, error: string}>}
 */
export async function materializeTailoredCv({
  envelope,
  coreRoot,
  dataRoot,
  cvTemplate,
  userTemplatesDir,
  reportFile,
  htmlPath,
  finalPdf,
  ats = false,
  sourceCv,
  embeddedLinks,
}) {
  if (envelope?.kind === "html" && typeof envelope.html === "string") {
    return { ok: true, html: envelope.html, warnings: [], ats: null };
  }
  if (envelope?.kind !== "json" || envelope.payload === null || typeof envelope.payload !== "object" || Array.isArray(envelope.payload)) {
    return { ok: false, error: "The CV envelope had no JSON payload to build from." };
  }

  const hasExplicitSource = typeof sourceCv === "string" && sourceCv.trim().length > 0;
  let cvMd;
  if (hasExplicitSource) {
    cvMd = sourceCv;
  } else {
    const cvPath = path.join(dataRoot, "cv.md");
    try {
      cvMd = fs.readFileSync(cvPath, "utf8");
    } catch (err) {
      return { ok: false, error: `cv.md could not be read, so the title check did not run: ${err.message}` };
    }
  }

  const warnings = [];
  const rawExperience = Array.isArray(envelope.payload.experience)
    ? envelope.payload.experience
    : Array.isArray(envelope.payload.work_experience)
      ? envelope.payload.work_experience
      : Array.isArray(envelope.payload.workExperience)
        ? envelope.payload.workExperience
        : Array.isArray(envelope.payload.experiences)
          ? envelope.payload.experiences
          : Array.isArray(envelope.payload.employment)
            ? envelope.payload.employment
            : envelope.payload.experience;
  const payload = {
    ...envelope.payload,
    candidate: normalizeCandidate(envelope.payload.candidate, dataRoot, cvMd, { preferSourceCvOnly: hasExplicitSource, embeddedLinks }),
    competencies: normalizeTagArray(envelope.payload.competencies),
    interests: normalizeTagArray(envelope.payload.interests),
    skills: normalizeSkills(envelope.payload.skills),
    experience: Array.isArray(rawExperience)
      ? rawExperience.map(copyEntry)
      : rawExperience,
  };
  // The sheet is envelope.format. The body width is payload.page_format.
  // One value here, or a letter body can be printed on an A4 sheet.
  if (PAGE_FORMATS.has(envelope.format)) payload.page_format = envelope.format;

  const titleCheck = await loadCore(coreRoot, "cv-title-check.mjs");
  fillMissingExperienceFromCv(payload, titleCheck.parseCvExperience(cvMd));
  const titles = titleWarnings(titleCheck, payload, cvMd);
  if (!titles.ok) return titles;
  warnings.push(...titles.warnings);

  const orderMod = await loadCore(coreRoot, "cv-experience-order.mjs");
  const restored = restoreNewestFirst(payload.experience, orderMod.parseExperienceStart);
  if (restored.reordered) {
    payload.experience = restored.experience;
    warnings.push("Experience roles were put back into newest-first order. Bullets can move inside a role. Roles stay in date order.");
  }

  const structureMod = await loadCore(coreRoot, "verify-cv-structure.mjs");
  warnings.push(...structureWarnings(structureMod.verifyStructure(payload, cvMd)));

  const scratch = runScratch(htmlPath);
  let keepScratch = false;
  try {
    fs.writeFileSync(scratch.json, JSON.stringify(payload));
    const template = cvTemplateAbsolute({ cvTemplate, codeRoot: coreRoot, userTemplatesDir, dataRoot });
    const built = await runNode(dataRoot, [
      path.join(coreRoot, "build-cv-html.mjs"),
      scratch.json,
      scratch.html,
      template,
    ]);
    if (!built.ok) {
      const detail = built.stderr || "build-cv-html.mjs failed.";
      return { ok: false, error: `Could not build the tailored CV. ${detail}` };
    }

    let html;
    try {
      html = applyContactHeaderUrls(fs.readFileSync(scratch.html, "utf8"), payload.candidate);
    } catch (err) {
      return { ok: false, error: `The tailored CV HTML was not written: ${err.message}` };
    }

    const repair = await restoreDriftedBullets({ coreRoot, dataRoot, payload, html });
    if (repair.warnings.length) {
      try {
        fs.writeFileSync(scratch.json, JSON.stringify(payload));
        const rebuilt = await runNode(dataRoot, [
          path.join(coreRoot, "build-cv-html.mjs"),
          scratch.json,
          scratch.html,
          template,
        ]);
        if (rebuilt.ok) {
          html = applyContactHeaderUrls(fs.readFileSync(scratch.html, "utf8"), payload.candidate);
          warnings.push(...repair.warnings);
        }
      } catch {
        // Keep the first build. generate-pdf's fact gate still decides.
      }
    }

    const report = reportPath(dataRoot, reportFile);
    if (report && fs.existsSync(/* turbopackIgnore: true */ report)) {
      warnings.push(...await keywordWarnings(coreRoot, dataRoot, report, scratch.html));
    }

    const atsVariant = ats === true
      ? await buildAtsVariant({ coreRoot, dataRoot, payload, scratch, finalPdf, warnings })
      : null;
    // The route saves htmlPath once the client is still connected. Writing it
    // here would publish a CV the route then drops on disconnect.
    fs.rmSync(scratch.json, { force: true });
    fs.rmSync(scratch.atsJson, { force: true });
    keepScratch = Boolean(atsVariant);
    return { ok: true, html, warnings, ats: atsVariant, scratchDir: keepScratch ? scratch.dir : undefined };
  } finally {
    if (!keepScratch) fs.rmSync(scratch.dir, { recursive: true, force: true });
  }
}

function normalizeLinkObj(val, domainOnly = false) {
  if (!val) return undefined;
  const cleanDisplay = (s) => {
    const base = String(s || "").trim().replace(/^https?:\/\/(?:www\.)?/i, "").replace(/[?#].*$/, "");
    if (!domainOnly) return base.replace(/\/+$/, "");
    return base.replace(/\/.*$/, "");
  };
  if (typeof val === "object" && !Array.isArray(val)) {
    const url = String(val.url ?? val.href ?? "").trim();
    const display = String(val.display ?? val.label ?? "").trim();
    if (!url) return undefined;
    return { url: /^https?:\/\//i.test(url) ? url : `https://${url}`, display: cleanDisplay(display || url) };
  }
  if (typeof val === "string") {
    const url = val.trim();
    if (!url) return undefined;
    return { url: /^https?:\/\//i.test(url) ? url : `https://${url}`, display: cleanDisplay(url) };
  }
  return undefined;
}

function readProfileCandidate(dataRoot) {
  try {
    const raw = fs.readFileSync(getProfilePath(dataRoot), "utf8");
    const doc = yaml.load(raw);
    const c = doc && typeof doc === "object" ? (doc.candidate || {}) : {};
    const contact = doc && typeof doc === "object" ? (doc.contact || {}) : {};
    return {
      name: String(c.full_name ?? doc?.name ?? "").trim(),
      title: String(c.title ?? c.headline ?? "").trim(),
      email: String(c.email ?? contact.email ?? "").trim(),
      phone: String(c.phone ?? contact.phone ?? "").trim(),
      phoneUrl: String(c.phone_url ?? c.phoneUrl ?? c.whatsapp ?? contact.phone_url ?? contact.phoneUrl ?? contact.whatsapp ?? "").trim(),
      location: String(c.location ?? c.city ?? "").trim(),
      linkedin: normalizeLinkObj(c.linkedin ?? contact.linkedin),
      github: normalizeLinkObj(c.github ?? contact.github),
      portfolio: normalizeLinkObj(c.portfolio_url ?? c.portfolio ?? c.website ?? contact.portfolio_url ?? contact.portfolio ?? contact.website, true),
    };
  } catch {
    return {};
  }
}

function nonEmptyStr(val) {
  if (val === null || val === undefined) return "";
  return String(val).trim();
}

function stripTrailingPunct(val) {
  return String(val || "").replace(/[.,;]+$/, "").trim();
}

function extractPhoneFromHead(head) {
  const matches = [...String(head || "").matchAll(/(?:^|[\s|:•·(])(\+?\d[\d\s().-]{7,18}\d)(?=$|[\s|,;•·)])/gm)];
  for (const m of matches) {
    const candidate = m[1].trim();
    if (/^\d{4}\s*[-–]\s*\d{4}$/.test(candidate)) continue;
    const digits = candidate.replace(/\D/g, "");
    if (digits.length >= 8 && digits.length <= 15) return candidate;
  }
  return "";
}

function collectHeadLinks(head, embeddedLinks) {
  const all = [];
  const seen = new Set();
  const push = (u) => {
    const clean = stripTrailingPunct(u);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      all.push(clean);
    }
  };
  if (Array.isArray(embeddedLinks)) {
    for (const u of embeddedLinks) push(u);
  }
  for (const m of String(head || "").matchAll(/\[[^\]]*\]\((https?:\/\/[^)\s]+)\)|(?:https?:\/\/[^\s|,)>]+)/gi)) {
    push(m[1] || m[0]);
  }
  return all;
}

export function extractCvHeaderCandidate(cvMd, embeddedLinks = []) {
  const text = String(cvMd ?? "");
  const beforeSection = text.split(/\n##\s/)[0] || "";
  const firstLines = text.split(/\r?\n/).slice(0, 20).join("\n");
  const head = beforeSection.length > 0 && beforeSection.length < firstLines.length ? beforeSection : firstLines;
  const allLinks = collectHeadLinks(head, embeddedLinks);
  const mailtoUrl = allLinks.find((u) => /^mailto:/i.test(u)) || "";
  const email = stripTrailingPunct(
    (mailtoUrl ? mailtoUrl.replace(/^mailto:/i, "").split("?")[0] : "") ||
      head.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ||
      "",
  );
  const phone = extractPhoneFromHead(head);
  const phoneUrl = allLinks.find((u) => /^https?:\/\/(?:wa\.me|api\.whatsapp\.com|whatsapp\.com)\//i.test(u) || /^tel:/i.test(u)) || "";
  const linkedin =
    allLinks.find((u) => /linkedin\.com\/in\//i.test(u)) ||
    stripTrailingPunct(head.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?(?:www\.)?linkedin\.com\/in\/[^\s|,)>]+/i)?.[0] || "");
  const github =
    allLinks.find((u) => /github\.com\//i.test(u)) ||
    stripTrailingPunct(head.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[^\s|,)>]+/i)?.[0] || "");
  const labeledPortfolio = stripTrailingPunct(
    head.match(/(?:web|website|portfolio|site)\s*:\s*(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s|,)>]*)?)/i)?.[1] || "",
  );
  const portfolio =
    allLinks.find(
      (u) =>
        /^https?:\/\//i.test(u) &&
        !/linkedin\.com|github\.com|wa\.me|api\.whatsapp\.com|whatsapp\.com/i.test(u),
    ) || labeledPortfolio;
  return {
    email,
    emailUrl: mailtoUrl,
    phone,
    phoneUrl,
    linkedin: normalizeLinkObj(linkedin),
    github: normalizeLinkObj(github),
    portfolio: normalizeLinkObj(portfolio, true),
  };
}

function normalizeCandidate(candidate, dataRoot, cvMd, opts = {}) {
  const raw = candidate && typeof candidate === "object" && !Array.isArray(candidate) ? candidate : {};
  const contact = raw.contact && typeof raw.contact === "object" && !Array.isArray(raw.contact) ? raw.contact : {};
  const prof = opts.preferSourceCvOnly ? {} : readProfileCandidate(dataRoot);
  const cvHead = extractCvHeaderCandidate(cvMd, opts.embeddedLinks);
  const out = { ...raw };
  delete out.contact;
  out.name = nonEmptyStr(raw.name) || nonEmptyStr(prof.name);
  out.title = nonEmptyStr(raw.title) || nonEmptyStr(raw.headline) || nonEmptyStr(prof.title);
  out.email = cvHead.email || nonEmptyStr(raw.email) || nonEmptyStr(contact.email) || nonEmptyStr(prof.email);
  out.emailUrl = cvHead.emailUrl || nonEmptyStr(raw.emailUrl ?? raw.email_url ?? contact.emailUrl ?? contact.email_url) || undefined;
  out.phone = cvHead.phone || nonEmptyStr(raw.phone) || nonEmptyStr(contact.phone) || nonEmptyStr(prof.phone);
  out.phoneUrl = cvHead.phoneUrl || nonEmptyStr(raw.phoneUrl ?? raw.phone_url ?? contact.phoneUrl ?? contact.phone_url) || nonEmptyStr(prof.phoneUrl) || undefined;
  out.location = nonEmptyStr(raw.location) || nonEmptyStr(contact.location) || nonEmptyStr(prof.location);
  out.linkedin = cvHead.linkedin || normalizeLinkObj(raw.linkedin ?? contact.linkedin) || prof.linkedin;
  out.github = cvHead.github || normalizeLinkObj(raw.github ?? contact.github) || prof.github;
  out.portfolio = cvHead.portfolio || normalizeLinkObj(raw.portfolio ?? raw.website ?? contact.portfolio ?? contact.website) || prof.portfolio;
  return out;
}

function stringifyTagValue(item) {
  if (typeof item === "string") return item.trim();
  if (item && typeof item === "object") {
    const primary = item.name || item.title || item.label || item.competency || item.skill || item.category || item.text || item.value || "";
    const sub = Array.isArray(item.items) ? item.items : Array.isArray(item.skills) ? item.skills : null;
    if (primary && sub && sub.length) return `${String(primary).trim()}: ${sub.map(stringifyTagValue).filter(Boolean).join(", ")}`;
    if (primary) return String(primary).trim();
    const vals = Object.values(item).flatMap((v) => (typeof v === "string" && v.trim() ? [v.trim()] : []));
    if (vals.length) return vals.join(" - ");
  }
  return String(item ?? "").trim();
}

function normalizeTagArray(val) {
  if (typeof val === "string") return val.split(",").map((x) => x.trim()).filter(Boolean);
  if (Array.isArray(val)) return val.map(stringifyTagValue).filter(Boolean);
  return val;
}

function toSkillItems(val) {
  if (Array.isArray(val)) return val.map(stringifyTagValue).filter(Boolean);
  if (typeof val === "string") return val.split(",").map((x) => x.trim()).filter(Boolean);
  if (val && typeof val === "object") {
    const one = stringifyTagValue(val);
    return one ? [one] : [];
  }
  return [];
}

function normalizeSkills(val) {
  if (val === null || val === undefined) return val;
  if (typeof val === "string") {
    const items = toSkillItems(val);
    return items.length ? [{ items }] : [];
  }
  if (!Array.isArray(val)) {
    if (typeof val === "object") {
      const out = [];
      for (const [k, v] of Object.entries(val)) {
        const items = toSkillItems(v);
        const category = String(k).trim();
        if (items.length) out.push(category ? { category, items } : { items });
      }
      return out;
    }
    return val;
  }

  const out = [];
  const uncategorized = [];
  for (const entry of val) {
    if (typeof entry === "string") {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      const colonIdx = trimmed.indexOf(":");
      if (colonIdx > 0 && colonIdx < 40 && trimmed.slice(colonIdx + 1).includes(",")) {
        const category = trimmed.slice(0, colonIdx).trim();
        const items = toSkillItems(trimmed.slice(colonIdx + 1));
        if (items.length) out.push(category ? { category, items } : { items });
      } else {
        uncategorized.push(trimmed);
      }
      continue;
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rawCat = entry.category ?? entry.group ?? entry.heading ?? entry.label ?? "";
    const altName = entry.name ?? entry.title ?? entry.skill ?? "";
    const rawItems =
      entry.items ??
      entry.skills ??
      entry.list ??
      entry.values ??
      entry.entries ??
      entry.technologies ??
      entry.tools ??
      entry.keywords;
    const items = toSkillItems(rawItems);
    const category = nonEmptyStr(rawCat) || (items.length ? nonEmptyStr(altName) : "");
    if (items.length) {
      out.push(category ? { category, items } : { items });
    } else {
      const single = nonEmptyStr(altName) || nonEmptyStr(rawCat);
      if (single) uncategorized.push(single);
    }
  }
  if (uncategorized.length) {
    out.push({ items: uncategorized });
  }
  return out;
}

function copyEntry(entry) {
  if (!entry || typeof entry !== "object") return entry;
  const next = Array.isArray(entry.bullets)
    ? { ...entry, bullets: [...entry.bullets] }
    : Array.isArray(entry.highlights)
      ? { ...entry, bullets: [...entry.highlights] }
      : Array.isArray(entry.achievements)
        ? { ...entry, bullets: [...entry.achievements] }
        : Array.isArray(entry.responsibilities)
          ? { ...entry, bullets: [...entry.responsibilities] }
          : Array.isArray(entry.points)
            ? { ...entry, bullets: [...entry.points] }
            : { ...entry };
  if (!String(next.company ?? "").trim()) {
    next.company = next.companyName || next.organization || next.employer || next.org || "";
  }
  if (!String(next.role ?? "").trim()) {
    next.role = next.title || next.position || next.jobTitle || next.job_title || next.roleTitle || next.jobRole || next.designation || "";
  }
  if (!String(next.dates ?? "").trim()) {
    next.dates = next.period || next.dateRange || next.date_range || next.duration || next.timeframe || next.years || (next.startDate ? `${next.startDate} - ${next.endDate || "Present"}` : "") || "";
  }
  if (Array.isArray(next.bullets)) {
    next.bullets = next.bullets.map(stringifyTagValue).filter(Boolean);
  }
  return next;
}

function fillMissingExperienceFromCv(payload, cvEntries) {
  if (!Array.isArray(payload?.experience) || !Array.isArray(cvEntries) || cvEntries.length === 0) return;
  const norm = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  payload.experience.forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const hasCompany = Boolean(String(entry.company ?? "").trim());
    const hasRole = Boolean(String(entry.role ?? "").trim());
    const hasDates = Boolean(String(entry.dates ?? "").trim());
    if (hasCompany && hasRole && hasDates) return;
    let matched = null;
    if (hasCompany) {
      const target = norm(entry.company);
      const hits = cvEntries.filter((c) => norm(c.company) === target);
      if (hits.length === 1) matched = hits[0];
    }
    if (!matched && payload.experience.length === cvEntries.length) {
      matched = cvEntries[idx];
    }
    if (!matched) return;
    if (!hasCompany && matched.company) entry.company = matched.company;
    if (!hasRole && matched.title) entry.role = matched.title;
    if (!hasDates && matched.dates) entry.dates = matched.dates;
  });
}

// stripMarkup first, as the verifier does for drift.line: an entity, tag or
// trademark sign left in the payload bullet would stop it matching its drift.
function bulletKey(check, text) {
  return check.normalizeClaim(check.stripMarkup(text)).replace(/[.;:,]+$/g, "").trim();
}

const LIST_ITEM_RE = /^\s*(?:[-*+•‣◦⁃∙]|\d+[.)])\s+/u;
const BLOCK_START_RE = /^\s*(?:[-*+•‣◦⁃∙]\s|\d+[.)]\s|#|\||>|<)|^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/u;

/**
 * Whole bullets and paragraphs of a Markdown source, soft-wrapped lines joined,
 * list markers dropped. drift.sourceLine is one sentence of one of these; the
 * restore writes the whole block back so its other sentences are not lost.
 */
function sourceBlocks(text) {
  const blocks = [];
  let current = null;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (!line.trim()) { current = null; continue; }
    if (current === null || BLOCK_START_RE.test(line)) {
      current = { heading: /^\s*#/.test(line), text: line.replace(LIST_ITEM_RE, "").trim() };
      blocks.push(current);
    } else {
      current.text += ` ${line.trim()}`;
    }
  }
  return blocks.filter((block) => !block.heading).map((block) => block.text);
}

function companyKey(cvMarkdown, name) {
  return cvMarkdown.toPlainText(String(name ?? "")).toLowerCase().trim();
}

/**
 * cv.md's experience blocks grouped by role, keyed by company. The roles come
 * from the core's cv-markdown, the same reader parseBaseCv uses. Each role's
 * lines then go through sourceBlocks rather than parseBaseCv, because
 * parseBaseCv keeps only the first line of a bullet: a bullet soft-wrapped in
 * cv.md (Pandoc wraps at 72 columns by default) would be restored cut short.
 */
function cvBlocksByRole(cvMarkdown, cvMd) {
  const roles = new Map();
  for (const lines of cvMarkdown.findExperienceSections(cvMd)) {
    let current = null;
    for (const line of lines) {
      const heading = cvMarkdown.parseCompanyHeading(line)
        ?? (cvMarkdown.headingText(line, 3) !== null ? { company: cvMarkdown.headingText(line, 3) } : null);
      if (heading) {
        const key = companyKey(cvMarkdown, heading.company);
        current = roles.get(key) ?? [];
        roles.set(key, current);
        continue;
      }
      if (current) current.push(line);
    }
  }
  return new Map([...roles].map(([key, lines]) => [key, sourceBlocks(lines.join("\n"))]));
}

/**
 * The full cv.md bullet of this role that a drift's anchor sentence belongs
 * to, or null. Only one role is searched, so a sentence two roles share with
 * different figures never carries one role's figure into the other. Two
 * different blocks matching inside the role is ambiguous: null, the gate decides.
 */
function fullSourceBullet(check, blocks, sourceLine) {
  const key = bulletKey(check, sourceLine);
  if (!key || !blocks) return null;
  const matches = new Set(blocks.filter((block) => bulletKey(check, block).includes(key)).map((block) => check.stripMarkup(block)));
  return matches.size === 1 ? [...matches][0] : null;
}

function clip(text, max = 160) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * The fact gate blocks a bullet whose verb the model changed ("Worked with"
 * became "Ran"). The CLI repairs that by restoring the cv.md wording; this does
 * the same on the local payload copy, once. It only replaces whole bullets a
 * blocking drift finding points at. It never edits config, and generate-pdf's
 * gate stays the final check. Any failure here leaves the first build as is.
 *
 * @returns {Promise<{warnings: string[]}>}
 */
async function restoreDriftedBullets({ coreRoot, dataRoot, payload, html }) {
  const warnings = [];
  try {
    const check = await loadCore(coreRoot, "verify-cv-facts.mjs");
    const cvMarkdown = await loadCore(coreRoot, "lib/cv-markdown.mjs");
    const cvPath = path.join(dataRoot, "cv.md");
    // Detection reads both files, as the gate does; replacement text comes from cv.md only.
    const result = check.verifyFacts(html, {
      sourcePaths: [cvPath, path.join(dataRoot, "article-digest.md")],
      configPath: path.join(dataRoot, "config", "cv-facts.json"),
    });
    const drifts = (result?.unsupportedFacts ?? []).filter((fact) => fact.kind === "drift" && fact.blocking === true);
    if (!drifts.length) return { warnings };
    const rolesBlocks = cvBlocksByRole(cvMarkdown, fs.readFileSync(/* turbopackIgnore: true */ cvPath, "utf8"));
    const entries = Array.isArray(payload.experience) ? payload.experience : [];
    const restored = new Set();
    for (const drift of drifts) {
      if (typeof drift.line !== "string" || typeof drift.sourceLine !== "string") continue;
      const claim = bulletKey(check, drift.line);
      if (!claim) continue;
      const added = Array.isArray(drift.added) && drift.added.length ? ` (not in cv.md: "${drift.added.join('", "')}")` : "";
      // verifyFacts reports identical bullets once, so every copy in every role is
      // checked, each against its own role in cv.md.
      entries.forEach((entry, entryIndex) => {
        if (!Array.isArray(entry?.bullets)) return;
        // Without the whole bullet from this role, leave it: writing the one
        // anchor sentence would drop its other sentences, and another role's
        // bullet could carry another figure. The gate decides.
        const source = fullSourceBullet(check, rolesBlocks.get(companyKey(cvMarkdown, entry.company)), drift.sourceLine);
        if (!source) return;
        entry.bullets.forEach((bullet, index) => {
          const slot = `${entryIndex}:${index}`;
          if (restored.has(slot) || typeof bullet !== "string" || !bulletKey(check, bullet).includes(claim)) return;
          entry.bullets[index] = source;
          restored.add(slot);
          warnings.push(`Restored the cv.md wording for a bullet the fact check would block${added}. Tailored: "${clip(bullet)}" → cv.md: "${clip(source)}"`);
        });
      });
    }
  } catch {
    return { warnings: [] };
  }
  return { warnings };
}

function reportPath(dataRoot, reportFile) {
  if (typeof reportFile !== "string" || !reportFile.trim()) return null;
  return path.isAbsolute(reportFile) ? reportFile : path.join(dataRoot, reportFile);
}

async function keywordWarnings(coreRoot, dataRoot, report, htmlPath) {
  const result = await runNode(dataRoot, [
    path.join(coreRoot, "keyword-match.mjs"),
    report,
    "--cv",
    htmlPath,
    "--json",
  ]);
  if (!result.ok) {
    return [`Keyword check did not run. ${result.stderr}`.trim()];
  }
  try {
    const start = result.stdout.indexOf("{");
    if (start < 0) throw new Error("no JSON");
    const coverage = JSON.parse(result.stdout.slice(start));
    const warnings = [];
    if (Array.isArray(coverage.missing) && coverage.missing.length) {
      warnings.push(`Keywords missing from the tailored CV: ${coverage.missing.join(", ")}.`);
    }
    return warnings;
  } catch {
    return ["Keyword check did not return a coverage report."];
  }
}

async function buildAtsVariant({ coreRoot, dataRoot, payload, scratch, finalPdf, warnings }) {
  let atsTemplate;
  try {
    const templates = await loadCore(coreRoot, "cv-templates.mjs");
    atsTemplate = templates.resolveTemplate("cv", "ats", { dir: path.join(coreRoot, "templates") });
  } catch (err) {
    warnings.push(`ATS PDF was not created: ${err.message}. Apply will use the styled PDF.`);
    return null;
  }
  let folded;
  try {
    const atsPayload = await loadCore(coreRoot, "ats-payload.mjs");
    folded = atsPayload.transformPayload(payload);
  } catch (err) {
    warnings.push(`ATS PDF was not created: ${err.message}. Apply will use the styled PDF.`);
    return null;
  }
  for (const finding of folded.findings ?? []) {
    const message = String(finding.message ?? "").slice(0, 180);
    warnings.push(`ATS lint ${finding.code}: ${message}`);
  }
  try {
    const body = JSON.stringify(folded.payload);
    if (typeof body !== "string") {
      warnings.push("ATS PDF was not created: the ATS payload was empty. Apply will use the styled PDF.");
      return null;
    }
    fs.writeFileSync(scratch.atsJson, body);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    warnings.push(`ATS PDF was not created: ${message}. Apply will use the styled PDF.`);
    return null;
  }
  const built = await runNode(dataRoot, [
    path.join(coreRoot, "build-cv-html.mjs"),
    scratch.atsJson,
    scratch.atsHtml,
    atsTemplate,
  ]);
  if (!built.ok) {
    warnings.push(`ATS PDF was not created: ${built.stderr || "the ATS HTML build failed"}. Apply will use the styled PDF.`);
    return null;
  }
  try {
    const atsHtml = applyContactHeaderUrls(fs.readFileSync(scratch.atsHtml, "utf8"), payload.candidate);
    fs.writeFileSync(scratch.atsHtml, atsHtml);
  } catch {
    // Keep generated ATS HTML as-is if rewrite fails.
  }
  return { html: scratch.atsHtml, finalPdf: atsPdfPath(finalPdf) };
}


function safeContactHref(url) {
  const trimmed = String(url ?? "").trim();
  if (!trimmed) return "";
  if (!/^(?:https?:\/\/|mailto:|tel:)/i.test(trimmed)) return "";
  return trimmed.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Preserve original header contact URLs (e.g. https://wa.me/... instead of tel:...,
 * or exact mailto:/linkedin/github/portfolio URLs from the uploaded CV header).
 * Falls back to build-cv-html.mjs's tel:/mailto: href when no explicit URL exists.
 */
export function applyContactHeaderUrls(html, candidate) {
  if (typeof html !== "string" || !candidate || typeof candidate !== "object") return html;
  const phoneHref = safeContactHref(candidate.phoneUrl);
  const emailHref = safeContactHref(candidate.emailUrl);
  if (!phoneHref && !emailHref) return html;

  return html.replace(/(<div\b[^>]*class="(?:[^"]*\s)?contact-row(?:\s[^"]*)?"[^>]*>)([\s\S]*?)(<\/div>)/i, (full, open, inner, close) => {
    let next = inner;
    if (phoneHref) {
      next = next.replace(/(<a\b[^>]*\bhref=")tel:[^"]*("[^>]*>)/i, `$1${phoneHref}$2`);
    }
    if (emailHref) {
      next = next.replace(/(<a\b[^>]*\bhref=")mailto:[^"]*("[^>]*>)/i, `$1${emailHref}$2`);
    }
    return `${open}${next}${close}`;
  });
}
