import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadResolver } from "./template-resolver.mjs";
import { TemplateRefusal } from "./template-refusal.mjs";
import * as yaml from "js-yaml";
import { patchProfileText } from "./profile-yaml-edit.mjs";
import { SAMPLE_CV_PAYLOAD, SAMPLE_COVER_PAYLOAD } from "./template-sample-resume.mjs";

const BASE_TEMPLATE = "standard";
const PREVIEW_TIMEOUT_MS = 20_000;

export function userTemplatesDir(dataRoot) {
  return path.join(dataRoot, "data", "templates");
}

const PROFILE_SECTION = { cv: "cv", cover: "cover_letter" };

function assertKind(kind) {
  if (!Object.hasOwn(PROFILE_SECTION, kind)) throw new Error(`Unknown template kind: ${String(kind).slice(0, 20)}`);
}

export function parseKind(value) {
  return value === "cv" || value === "cover" ? value : null;
}

export async function listTemplatesOfKind(codeRoot, kind, { profilePath, userDir } = {}) {
  assertKind(kind);
  const resolver = await loadResolver(codeRoot);
  const listed = resolver.listTemplates(kind, userDir ? { userDir } : {});
  const configured = resolver.loadProfileDefault(kind, profilePath ? { profilePath } : {});
  const wanted = configured ? resolver.kebab(configured) : BASE_TEMPLATE;

  const defaultName = listed.some((t) => t.name === wanted) ? wanted : BASE_TEMPLATE;
  return {
    templates: listed.map((t) => ({ name: t.name, displayName: t.displayName, layer: t.layer, isDefault: t.name === defaultName })),
    defaultName,
  };
}

export const listCvTemplates = (codeRoot, opts) => listTemplatesOfKind(codeRoot, "cv", opts);

export async function assertSelectableTemplate(codeRoot, name, kind = "cv", { userDir } = {}) {
  assertKind(kind);
  const resolver = await loadResolver(codeRoot);
  const listed = resolver.listTemplates(kind, userDir ? { userDir } : {});
  if (typeof name !== "string" || !listed.some((t) => t.name === name)) {
    throw new TemplateRefusal(`Template not found: ${String(name).slice(0, 80)}`, 404);
  }
  return resolver.resolveTemplate(kind, name, userDir ? { userDir } : {});
}

function editProfile(source, patch, merged) {
  const edited = patchProfileText(source, patch, merged);
  if (edited !== null) return edited;
  if (/(^|\s)#/m.test(source)) {
    throw new Error(
      "config/profile.yml has comments and a layout this edit cannot place without dropping them (for example cv written as { template: ... }). Set the template in the file by hand, or write that section as an indented block.",
    );
  }
  return yaml.dump(merged, { lineWidth: 100, noRefs: true });
}

export function profileWithTemplate(source, kind, name) {
  assertKind(kind);
  const section = PROFILE_SECTION[kind];
  const doc = yaml.load(source) ?? {};
  if (!isMapping(doc)) throw new Error("config/profile.yml is not a mapping of settings; refusing to rewrite it.");
  if (doc[section] !== undefined && doc[section] !== null && !isMapping(doc[section])) {
    throw new Error(`config/profile.yml has a ${section} entry that is not a mapping; refusing to rewrite it.`);
  }
  const merged = { ...doc, [section]: { ...(doc[section] ?? {}), template: name } };
  return editProfile(source, { [section]: { template: name } }, merged);
}

export const profileWithCvTemplate = (source, name) => profileWithTemplate(source, "cv", name);

export async function renderTemplatePreview(codeRoot, name, kind = "cv", { userDir } = {}) {
  const templatePath = await assertSelectableTemplate(codeRoot, name, kind, { userDir });
  if (kind === "cover") {
    const mod = await import(/* webpackIgnore: true */ pathToFileURL(path.join(codeRoot, "generate-cover-letter.mjs")).href);
    return mod.buildHtml(structuredClone(SAMPLE_COVER_PAYLOAD), templatePath);
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "template-preview-"));
  try {
    const input = path.join(dir, "payload.json");
    const output = path.join(dir, "preview.html");
    await fs.writeFile(input, JSON.stringify(SAMPLE_CV_PAYLOAD));
    await new Promise((resolve, reject) => {
      execFile(
        process.execPath,
        [path.join(codeRoot, "build-cv-html.mjs"), input, output, templatePath],
        { cwd: codeRoot, timeout: PREVIEW_TIMEOUT_MS, windowsHide: true },
        (err, _out, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve(undefined)),
      );
    });
    return await fs.readFile(output, "utf8");
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

const PREVIEW_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";

export function withPreviewCsp(html) {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;

  const tokens = /<!--[\s\S]*?-->|<head(?=[\s>])[^>]*>/gi;
  let match;
  while ((match = tokens.exec(html))) {
    if (match[0].startsWith("<!--")) continue;
    const end = match.index + match[0].length;
    return html.slice(0, end) + meta + html.slice(end);
  }
  return meta + html;
}

function isMapping(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
