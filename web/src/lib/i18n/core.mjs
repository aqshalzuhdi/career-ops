

export const LOCALES =  (["en"]);
export const DEFAULT_LOCALE = "en";
export const LOCALE_COOKIE = "career-ops-locale";

const DICTIONARIES = {};

export function isLocale(value) {
  return typeof value === "string" &&  (LOCALES).includes(value);
}

export function normalizeLocale(value, fallback = DEFAULT_LOCALE) {
  if (isLocale(value)) return value;
  if (typeof value === "string") {
    const base = value.trim().toLowerCase().split(/[-_]/)[0];
    if (isLocale(base)) return base;
  }
  return fallback;
}

export function interpolate(text, vars) {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

export function translate(locale, key, vars) {
  const dict = DICTIONARIES[locale];
  const text = dict && Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
  return interpolate(text, vars);
}

export function makeT(locale) {
  const t = (key, vars) => translate(locale, key, vars);
  t.n = (count, one, other, vars) => {
    const all = { n: count, ...(vars || {}) };
    if (locale === "en") return interpolate(count === 1 ? one : other, all);
    const dict = DICTIONARIES[locale] || {};
    const text = dict[other] ?? dict[one] ?? (count === 1 ? one : other);
    return interpolate(text, all);
  };

  t.ctx = (context, key, vars) => {
    const dict = DICTIONARIES[locale] || {};
    const scoped = `${context}|${key}`;
    if (Object.prototype.hasOwnProperty.call(dict, scoped)) return interpolate(dict[scoped], vars);
    return translate(locale, key, vars);
  };
  t.locale = locale;
  return t;
}

export function intlLocale(_locale) {
  return "en-US";
}
