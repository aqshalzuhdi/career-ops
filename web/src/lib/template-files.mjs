import fs from "node:fs/promises";
import path from "node:path";
import { loadResolver } from "./template-resolver.mjs";
import { TemplateRefusal, refusalFrom } from "./template-refusal.mjs";
import { assertInsideUserDir } from "./template-ownership.mjs";

const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_NAME = 40;
const BASE_NAME = "standard";

export function isValidTemplateName(name) {
  return typeof name === "string" && name.length <= MAX_NAME && name !== BASE_NAME && NAME_RE.test(name);
}

function assertValidName(name) {
  if (!isValidTemplateName(name)) {
    throw new TemplateRefusal(
      `Template name must be lowercase letters and digits joined by single hyphens, at most ${MAX_NAME} characters, and not "${BASE_NAME}".`,
    );
  }
}

function listing(resolver, kind, userDir) {
  return resolver.listTemplates(kind, { userDir });
}

function findEntry(resolver, kind, userDir, name, { user = false } = {}) {
  const entry = listing(resolver, kind, userDir).find((t) => t.name === name);
  if (!entry) throw new TemplateRefusal(`Template not found: ${String(name).slice(0, 80)}`, 404);
  if (user && entry.layer !== "user") throw new TemplateRefusal("Only your own templates can be changed. Duplicate this one first.");
  return entry;
}

function assertNameFree(resolver, kind, userDir, name) {
  if (listing(resolver, kind, userDir).some((t) => t.name === name)) {
    throw new TemplateRefusal(`A template named "${name}" already exists.`);
  }
}

function retitle(text, from, to, prettify) {
  return text.replace(/(<!--\s*career-ops-template[\s\S]*?^name:[ \t]*)(.*)$/m, (all, head, shown) =>
    shown.trim() === prettify(from) ? `${head}${prettify(to)}` : all,
  );
}

export async function duplicateTemplate(codeRoot, { kind, from, name, userDir }) {
  assertValidName(name);
  const resolver = await loadResolver(codeRoot);
  const source = findEntry(resolver, kind, userDir, from);

  try {
    resolver.resolveTemplate(kind, from, { userDir });
  } catch (e) {
    throw refusalFrom(e, "That template cannot be copied because it does not resolve: ");
  }
  assertNameFree(resolver, kind, userDir, name);

  const prefix = resolver.KINDS[kind].prefix;
  const file = `${prefix}.${name}.html`;
  const text = retitle(await fs.readFile(source.path, "utf8"), from, name, resolver.prettify);

  if (source.pack) {
    const dest = path.join(userDir, name);
    await fs.mkdir(userDir, { recursive: true });

    try {
      await fs.mkdir(dest);
    } catch (e) {
      if (e.code === "EEXIST") throw new TemplateRefusal(`A folder named "${name}" already exists in your templates.`);
      throw e;
    }
    try {
      await fs.writeFile(path.join(dest, file), text, { flag: "wx" });
      const sections = path.join(path.dirname(source.path), "sections");
      await fs.cp(sections, path.join(dest, "sections"), { recursive: true, errorOnExist: true, force: false }).catch((e) => {
        if (e.code !== "ENOENT") throw e;
      });
    } catch (e) {
      await fs.rm(dest, { recursive: true, force: true });
      throw e;
    }
  } else {
    await fs.mkdir(userDir, { recursive: true });
    await fs.writeFile(path.join(userDir, file), text, { flag: "wx" });
  }
  return { name };
}

function defaultName(resolver, kind, profilePath) {
  let configured;
  try {
    configured = resolver.loadProfileDefault(kind, { ...(profilePath ? { profilePath } : {}), strict: true });
  } catch (cause) {
    throw new TemplateRefusal("Your profile could not be read, so the default template is unknown. Fix the profile and try again.", 409, { cause });
  }
  return configured ? resolver.kebab(configured) : BASE_NAME;
}

async function moveTemplate(codeRoot, { kind, name, to, userDir }) {
  assertValidName(to);
  const resolver = await loadResolver(codeRoot);
  const entry = findEntry(resolver, kind, userDir, name, { user: true });
  await assertInsideUserDir(entry, userDir);
  assertNameFree(resolver, kind, userDir, to);

  const prefix = resolver.KINDS[kind].prefix;
  const next = path.join(path.dirname(entry.path), `${prefix}.${to}.html`);
  const text = retitle(await fs.readFile(entry.path, "utf8"), name, to, resolver.prettify);
  await fs.writeFile(next, text, { flag: "wx" });
  await fs.rm(entry.path);
}

export async function renameTemplate(codeRoot, { kind, name, to, userDir, profilePath }) {
  assertValidName(to);
  const resolver = await loadResolver(codeRoot);

  const wasDefault = defaultName(resolver, kind, profilePath) === name;
  await moveTemplate(codeRoot, { kind, name, to, userDir });
  return { wasDefault };
}

export async function renameTemplateAndFollow(codeRoot, opts, updateProfile) {
  const { wasDefault } = await renameTemplate(codeRoot, opts);
  if (!wasDefault) return { wasDefault };
  try {
    await updateProfile();
  } catch (cause) {
    try {
      await moveTemplate(codeRoot, { ...opts, name: opts.to, to: opts.name });
    } catch {
      throw new TemplateRefusal(`Renamed to "${opts.to}", but the profile still names "${opts.name}" and the file could not be put back.`, 409, { cause });
    }
    throw new TemplateRefusal("Nothing was renamed: the profile could not be updated.", 409, { cause });
  }
  return { wasDefault };
}

export async function deleteTemplate(codeRoot, { kind, name, userDir, profilePath }) {
  const resolver = await loadResolver(codeRoot);
  const entry = findEntry(resolver, kind, userDir, name, { user: true });
  await assertInsideUserDir(entry, userDir);
  if (defaultName(resolver, kind, profilePath) === name) {
    throw new TemplateRefusal("This is your default template. Make another one the default first.");
  }
  await fs.rm(entry.path);
  const dir = path.dirname(entry.path);
  if (entry.pack && path.resolve(dir) !== path.resolve(userDir)) {
    const left = (await fs.readdir(dir)).some((f) => /^(cv-template|cover-letter-template)(\.|$)/.test(f));
    if (!left) {

      await fs.rm(path.join(dir, "sections"), { recursive: true, force: true });
      await fs.rmdir(dir).catch((e) => {
        if (e.code !== "ENOTEMPTY" && e.code !== "EEXIST") throw e;
      });
    }
  }
}
