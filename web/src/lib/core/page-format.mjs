import path from "node:path";
import { pathToFileURL } from "node:url";
import { DEFAULT_PAGE_FORMAT, PAGE_FORMATS } from "../page-formats.mjs";

const SETTINGS = new Set(["a4", "letter", "auto"]);

async function loadCore(coreRoot) {
  try {
    return await import(/* webpackIgnore: true */ pathToFileURL(path.join(coreRoot, "lib", "page-format.mjs")).href);
  } catch {
    return null;
  }
}

export async function readPageFormatSetting(coreRoot, profilePath) {
  const none = { setting: null, letterCountries: [] };
  const mod = await loadCore(coreRoot);
  if (typeof mod?.readProfilePageSetting !== "function") return none;
  let setting;
  try {
    setting = mod.readProfilePageSetting(profilePath);
  } catch {
    return none;
  }
  if (!SETTINGS.has(setting)) return none;
  if (setting !== "auto") return { setting, letterCountries: [] };
  const letterCountries = mod.LETTER_COUNTRIES instanceof Set ? [...mod.LETTER_COUNTRIES].sort() : [];

  return letterCountries.length > 0 ? { setting, letterCountries } : none;
}

export async function normalizeChosenPageFormat(coreRoot, value) {
  const mod = await loadCore(coreRoot);
  if (typeof mod?.normalizePageFormat !== "function") {
    throw new Error("The page format rules could not be loaded from the career-ops checkout.");
  }
  return mod.normalizePageFormat(value);
}

export async function resolveRenderPageFormat(coreRoot, { setting = null, declared = null, country = null } = {}) {
  const warnings = [];
  if (setting === "a4" || setting === "letter") {
    if (declared && declared !== setting) {
      warnings.push(`The agent declared ${declared}, but page_format in your profile is ${setting}; rendering ${setting}.`);
    }
    return { format: setting, warnings };
  }
  if (setting === "auto") {
    const mod = await loadCore(coreRoot);
    const known = typeof mod?.pageFormatForCountry === "function" ? mod.pageFormatForCountry(country) : null;
    if (!known) {
      warnings.push(country
        ? `page_format is auto, but "${String(country).slice(0, 16)}" is not a two-letter country code; defaulting to ${DEFAULT_PAGE_FORMAT}.`
        : `page_format is auto, but the agent named no country; defaulting to ${DEFAULT_PAGE_FORMAT}.`);
    }
    const format = typeof mod?.resolvePageFormat === "function"
      ? mod.resolvePageFormat("auto", { country })
      : known ?? DEFAULT_PAGE_FORMAT;
    return { format: PAGE_FORMATS.has(format) ? format : DEFAULT_PAGE_FORMAT, warnings };
  }
  if (declared && PAGE_FORMATS.has(declared)) return { format: declared, warnings };
  warnings.push(`The agent declared no page format; defaulting to ${DEFAULT_PAGE_FORMAT}.`);
  return { format: DEFAULT_PAGE_FORMAT, warnings };
}
