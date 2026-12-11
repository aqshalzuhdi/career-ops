import path from "node:path";
import { pathToFileURL } from "node:url";
import { BASE_CV_TEMPLATE } from "../run-prompts.mjs";

export async function resolveCvTemplate(coreRoot, dataRoot) {
  const file = path.join(coreRoot, "cv-templates.mjs");
  try {
    const mod = await import(/* webpackIgnore: true */ pathToFileURL(file).href);
    if (typeof mod?.resolveTemplate !== "function") return BASE_CV_TEMPLATE;
    const profile = process.env.CAREER_OPS_PROFILE?.trim();
    const abs = mod.resolveTemplate("cv", null, {
      fallback: true,

      profilePath: profile ? path.resolve(coreRoot, profile) : undefined,
    });
    if (typeof abs !== "string" || !abs) return BASE_CV_TEMPLATE;

    const userDir = dataRoot ? coreUserTemplatesDir(mod) : null;
    const base = userDir && isInside(userDir, abs) ? dataRoot : coreRoot;

    const rel = posixRelative(base, abs);
    return rel || BASE_CV_TEMPLATE;
  } catch {
    return BASE_CV_TEMPLATE;
  }
}

export async function resolveUserTemplatesDir(coreRoot, dataRoot) {
  if (!dataRoot) return null;
  try {
    const mod = await import(/* webpackIgnore: true */ pathToFileURL(path.join(coreRoot, "cv-templates.mjs")).href);
    const userDir = coreUserTemplatesDir(mod);
    if (!userDir || !isInside(dataRoot, userDir)) return null;
    return posixRelative(dataRoot, userDir) || null;
  } catch {
    return null;
  }
}

function coreUserTemplatesDir(mod) {
  if (typeof mod?.DEFAULT_USER_TEMPLATES_DIR !== "function") return null;
  const dir = mod.DEFAULT_USER_TEMPLATES_DIR();
  return typeof dir === "string" && dir ? dir : null;
}

function isInside(dir, file) {
  const rel = path.relative(dir, file);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function posixRelative(from, to) {
  return path.relative(from, to).split(path.sep).join("/");
}
