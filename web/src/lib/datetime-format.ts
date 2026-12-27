export const DEFAULT_APP_TIMEZONE = "Asia/Jakarta";

export function isValidTimeZone(candidate?: string | null): boolean {
  const tz = String(candidate || "").trim();
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve display timezone with precedence:
 * 1) Explicit valid timezone argument (e.g. user preference / admin default)
 * 2) User's browser timezone when running on client
 * 3) Explicit fallback timezone or DEFAULT_APP_TIMEZONE (Asia/Jakarta)
 */
export function resolveDisplayTimeZone(
  preferredTimeZone?: string | null,
  fallbackTimeZone: string = DEFAULT_APP_TIMEZONE,
): string {
  if (isValidTimeZone(preferredTimeZone)) {
    return String(preferredTimeZone).trim();
  }
  if (typeof window !== "undefined") {
    try {
      const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (isValidTimeZone(browserTz)) return browserTz;
    } catch {
      // ignore and fall back
    }
  }
  if (isValidTimeZone(fallbackTimeZone)) {
    return String(fallbackTimeZone).trim();
  }
  return DEFAULT_APP_TIMEZONE;
}

/**
 * Parse ISO-8601, epoch ms, Date, or MySQL DATETIME ("YYYY-MM-DD HH:mm:ss") safely.
 * MySQL DATETIME strings without explicit offset are treated as UTC so stored UTC
 * timestamps are never double-shifted when converted for display.
 */
export function parseAnyDate(
  value: string | number | Date | null | undefined,
): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === "number") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const raw = String(value).trim();
  if (!raw) return null;
  const mysqlMatch = raw.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/);
  const normalized = mysqlMatch ? `${mysqlMatch[1]}T${mysqlMatch[2]}Z` : raw;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface DateFormatOptions {
  timeZone?: string | null;
  fallbackTimeZone?: string;
  locale?: string;
  withSeconds?: boolean;
  showTzLabel?: boolean;
  empty?: string;
}

export function formatDateTimeDisplay(
  value: string | number | Date | null | undefined,
  opts: DateFormatOptions = {},
): string {
  const empty = opts.empty ?? "-";
  const d = parseAnyDate(value);
  if (!d) return empty;
  const tz = resolveDisplayTimeZone(opts.timeZone, opts.fallbackTimeZone);
  const locale = opts.locale || "id-ID";
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: tz,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      ...(opts.withSeconds ? { second: "2-digit" } : {}),
      hourCycle: "h23",
      ...(opts.showTzLabel ? { timeZoneName: "short" } : {}),
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

export function formatDateDisplay(
  value: string | number | Date | null | undefined,
  opts: Pick<DateFormatOptions, "timeZone" | "fallbackTimeZone" | "locale" | "empty"> = {},
): string {
  const empty = opts.empty ?? "-";
  const d = parseAnyDate(value);
  if (!d) return empty;
  const tz = resolveDisplayTimeZone(opts.timeZone, opts.fallbackTimeZone);
  const locale = opts.locale || "id-ID";
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: tz,
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/**
 * Returns calendar day key "YYYY-MM-DD" in the effective timezone.
 */
export function getDateKeyInTimeZone(
  value: Date | string | number = new Date(),
  timeZone?: string | null,
  fallbackTimeZone: string = DEFAULT_APP_TIMEZONE,
): string {
  const d = parseAnyDate(value) ?? new Date();
  const tz = resolveDisplayTimeZone(timeZone, fallbackTimeZone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
