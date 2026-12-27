import fs from "node:fs";
import path from "node:path";
import type { RowDataPacket } from "mysql2/promise";
import { recordErrorLog } from "@/lib/error-logger";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import {
  downloadTimezoneSettingsBackupFromU3,
  uploadTimezoneSettingsBackupToU3,
} from "@/lib/u3-storage";

export type TimezoneRecord = {
  code: string;
  label: string;
  offsetLabel: string;
  active: boolean;
  isSystem: boolean;
};

export type TimezoneSettingsPayload = {
  defaultTimezone: string;
  timezones: TimezoneRecord[];
  updatedAt: string;
};

export type TimezoneSettingsSource = "mysql" | "u3" | "local" | "seed";

export class TimezoneValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimezoneValidationError";
  }
}

export const DEFAULT_TIMEZONE_CODE = "Asia/Jakarta";

export const DEFAULT_TIMEZONES: TimezoneRecord[] = [
  { code: "Asia/Jakarta", label: "WIB — Jakarta / Indonesia Barat", offsetLabel: "UTC+07:00", active: true, isSystem: true },
  { code: "Asia/Makassar", label: "WITA — Makassar / Indonesia Tengah", offsetLabel: "UTC+08:00", active: true, isSystem: true },
  { code: "Asia/Jayapura", label: "WIT — Jayapura / Indonesia Timur", offsetLabel: "UTC+09:00", active: true, isSystem: true },
  { code: "Asia/Singapore", label: "SGT — Singapore", offsetLabel: "UTC+08:00", active: true, isSystem: true },
  { code: "UTC", label: "UTC — Coordinated Universal Time", offsetLabel: "UTC+00:00", active: true, isSystem: true },
];

export function isValidIanaTimezone(tz: string): boolean {
  const clean = String(tz || "").trim();
  if (!clean) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: clean });
    return true;
  } catch {
    return false;
  }
}

export function computeTimezoneOffsetLabel(tz: string, date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      timeZoneName: "shortOffset",
    }).formatToParts(date);
    const raw = parts.find((p) => p.type === "timeZoneName")?.value || "";
    if (!raw || raw === "GMT" || raw === "UTC") return "UTC+00:00";
    const m = raw.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
    if (!m) return raw.replace("GMT", "UTC");
    const sign = m[1];
    const hh = String(m[2]).padStart(2, "0");
    const mm = String(m[3] || "00").padStart(2, "0");
    return `UTC${sign}${hh}:${mm}`;
  } catch {
    return "UTC";
  }
}

let tableReady = false;

function getLocalFilePath(): string {
  const dataRoot = process.env.CAREER_OPS_DATA_DIR || path.resolve(process.cwd(), "..", "data");
  return path.join(dataRoot, "timezone-settings.json");
}

function readLocalFile(): TimezoneSettingsPayload | null {
  try {
    const file = getLocalFilePath();
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<TimezoneSettingsPayload>;
    if (!Array.isArray(parsed?.timezones) || parsed.timezones.length === 0) return null;
    const defaultTimezone =
      typeof parsed.defaultTimezone === "string" && isValidIanaTimezone(parsed.defaultTimezone)
        ? parsed.defaultTimezone
        : DEFAULT_TIMEZONE_CODE;
    return {
      defaultTimezone,
      timezones: parsed.timezones,
      updatedAt: String(parsed.updatedAt || new Date().toISOString()),
    };
  } catch (err) {
    void recordErrorLog({
      source: "timezone-settings-store",
      username: "system",
      error: err,
      context: { operation: "read_local" },
    });
    return null;
  }
}

function writeLocalFile(payload: TimezoneSettingsPayload): void {
  try {
    const file = getLocalFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(payload, null, 2), "utf8");
  } catch (err) {
    void recordErrorLog({
      source: "timezone-settings-store",
      username: "system",
      error: err,
      context: { operation: "write_local" },
    });
  }
}

async function mirrorSnapshot(payload: TimezoneSettingsPayload): Promise<void> {
  writeLocalFile(payload);
  await uploadTimezoneSettingsBackupToU3(JSON.stringify(payload, null, 2));
}

async function ensureTable(): Promise<void> {
  if (tableReady || !isMysqlEnabled()) return;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await pool.execute(`
    CREATE TABLE IF NOT EXISTS co_timezone_settings (
      setting_key VARCHAR(64) PRIMARY KEY,
      payload_json LONGTEXT NOT NULL,
      updated_at VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  tableReady = true;
}

export async function getTimezoneSettings(): Promise<{
  settings: TimezoneSettingsPayload;
  source: TimezoneSettingsSource;
}> {
  const seedPayload: TimezoneSettingsPayload = {
    defaultTimezone: DEFAULT_TIMEZONE_CODE,
    timezones: DEFAULT_TIMEZONES,
    updatedAt: "2026-12-27T00:00:00.000Z",
  };

  // 1. Primary SOT: MySQL
  if (isMysqlEnabled()) {
    try {
      await ensureTable();
      const pool = getMysqlPool();
      const [rows] = await pool.execute<RowDataPacket[]>(
        "SELECT payload_json FROM co_timezone_settings WHERE setting_key = ? LIMIT 1",
        ["global"],
      );
      if (rows.length > 0 && rows[0].payload_json) {
        const parsed = JSON.parse(String(rows[0].payload_json)) as Partial<TimezoneSettingsPayload>;
        if (Array.isArray(parsed?.timezones) && parsed.timezones.length > 0) {
          return {
            settings: {
              defaultTimezone:
                typeof parsed.defaultTimezone === "string" && isValidIanaTimezone(parsed.defaultTimezone)
                  ? parsed.defaultTimezone
                  : DEFAULT_TIMEZONE_CODE,
              timezones: parsed.timezones,
              updatedAt: String(parsed.updatedAt || new Date().toISOString()),
            },
            source: "mysql",
          };
        }
      }
      // First-run seed from U3 -> local -> built-in default
      let initial = seedPayload;
      const u3Raw = await downloadTimezoneSettingsBackupFromU3();
      if (u3Raw) {
        try {
          const parsed = JSON.parse(u3Raw) as Partial<TimezoneSettingsPayload>;
          if (Array.isArray(parsed?.timezones) && parsed.timezones.length > 0) {
            initial = {
              defaultTimezone:
                typeof parsed.defaultTimezone === "string" && isValidIanaTimezone(parsed.defaultTimezone)
                  ? parsed.defaultTimezone
                  : DEFAULT_TIMEZONE_CODE,
              timezones: parsed.timezones,
              updatedAt: String(parsed.updatedAt || new Date().toISOString()),
            };
          }
        } catch {
          // ignore invalid U3 snapshot and fall through to local/seed
        }
      } else {
        const local = readLocalFile();
        if (local) initial = local;
      }
      await pool.execute(
        `INSERT INTO co_timezone_settings (setting_key, payload_json, updated_at)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE payload_json = VALUES(payload_json), updated_at = VALUES(updated_at)`,
        ["global", JSON.stringify(initial), initial.updatedAt],
      );
      await mirrorSnapshot(initial);
      return { settings: initial, source: "mysql" };
    } catch (err) {
      void recordErrorLog({
        source: "timezone-settings-store",
        username: "system",
        error: err,
        context: { operation: "get_mysql" },
      });
    }
  }

  // 2. Fallback 1: U3
  const u3Raw = await downloadTimezoneSettingsBackupFromU3();
  if (u3Raw) {
    try {
      const parsed = JSON.parse(u3Raw) as Partial<TimezoneSettingsPayload>;
      if (Array.isArray(parsed?.timezones) && parsed.timezones.length > 0) {
        return {
          settings: {
            defaultTimezone:
              typeof parsed.defaultTimezone === "string" && isValidIanaTimezone(parsed.defaultTimezone)
                ? parsed.defaultTimezone
                : DEFAULT_TIMEZONE_CODE,
            timezones: parsed.timezones,
            updatedAt: String(parsed.updatedAt || new Date().toISOString()),
          },
          source: "u3",
        };
      }
    } catch (err) {
      void recordErrorLog({
        source: "timezone-settings-store",
        username: "system",
        error: err,
        context: { operation: "parse_u3" },
      });
    }
  }

  // 3. Fallback 2: Local JSON
  const local = readLocalFile();
  if (local) return { settings: local, source: "local" };

  // 4. Built-in seed
  return { settings: seedPayload, source: "seed" };
}

async function persistSettings(next: TimezoneSettingsPayload): Promise<TimezoneSettingsPayload> {
  const payload: TimezoneSettingsPayload = {
    defaultTimezone: isValidIanaTimezone(next.defaultTimezone) ? next.defaultTimezone : DEFAULT_TIMEZONE_CODE,
    timezones: next.timezones,
    updatedAt: new Date().toISOString(),
  };
  if (isMysqlEnabled()) {
    try {
      await ensureTable();
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO co_timezone_settings (setting_key, payload_json, updated_at)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE payload_json = VALUES(payload_json), updated_at = VALUES(updated_at)`,
        ["global", JSON.stringify(payload), payload.updatedAt],
      );
    } catch (err) {
      void recordErrorLog({
        source: "timezone-settings-store",
        username: "system",
        error: err,
        context: { operation: "persist_mysql" },
      });
    }
  }
  await mirrorSnapshot(payload);
  return payload;
}

export async function addTimezone(input: { code?: unknown; label?: unknown }): Promise<TimezoneSettingsPayload> {
  const code = typeof input.code === "string" ? input.code.trim() : "";
  const label = typeof input.label === "string" ? input.label.trim() : "";
  if (!isValidIanaTimezone(code)) {
    throw new TimezoneValidationError(`Timezone IANA tidak valid: "${code}". Contoh: Asia/Jakarta, Asia/Tokyo.`);
  }
  const { settings } = await getTimezoneSettings();
  if (settings.timezones.some((t) => t.code.toLowerCase() === code.toLowerCase())) {
    throw new TimezoneValidationError(`Timezone "${code}" sudah ada.`);
  }
  const nextItem: TimezoneRecord = {
    code,
    label: label || code,
    offsetLabel: computeTimezoneOffsetLabel(code),
    active: true,
    isSystem: false,
  };
  return persistSettings({
    ...settings,
    timezones: [...settings.timezones, nextItem],
  });
}

export async function updateTimezoneSettings(input: {
  defaultTimezone?: unknown;
  code?: unknown;
  label?: unknown;
  active?: unknown;
}): Promise<TimezoneSettingsPayload> {
  const { settings } = await getTimezoneSettings();
  let nextDefault = settings.defaultTimezone;
  let nextList = [...settings.timezones];

  if (typeof input.defaultTimezone === "string" && input.defaultTimezone.trim()) {
    const candidate = input.defaultTimezone.trim();
    if (!isValidIanaTimezone(candidate)) {
      throw new TimezoneValidationError(`Default timezone tidak valid: "${candidate}".`);
    }
    const found = nextList.find((t) => t.code === candidate);
    if (!found) {
      throw new TimezoneValidationError(`Timezone "${candidate}" belum terdaftar di master data.`);
    }
    nextDefault = found.code;
  }

  if (typeof input.code === "string" && input.code.trim()) {
    const code = input.code.trim();
    const idx = nextList.findIndex((t) => t.code === code);
    if (idx === -1) throw new TimezoneValidationError(`Timezone "${code}" tidak ditemukan.`);
    const existing = nextList[idx];
    nextList[idx] = {
      ...existing,
      label: typeof input.label === "string" && input.label.trim() ? input.label.trim() : existing.label,
      active: typeof input.active === "boolean" ? input.active : existing.active,
    };
  }

  return persistSettings({
    defaultTimezone: nextDefault,
    timezones: nextList,
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteTimezone(codeRaw: string): Promise<TimezoneSettingsPayload> {
  const code = String(codeRaw || "").trim();
  const { settings } = await getTimezoneSettings();
  const target = settings.timezones.find((t) => t.code === code);
  if (!target) throw new TimezoneValidationError(`Timezone "${code}" tidak ditemukan.`);
  if (target.isSystem) {
    throw new TimezoneValidationError("Timezone bawaan sistem tidak bisa dihapus — nonaktifkan saja.");
  }
  if (settings.defaultTimezone === code) {
    throw new TimezoneValidationError("Tidak bisa menghapus timezone yang sedang dipakai sebagai default global.");
  }
  return persistSettings({
    ...settings,
    timezones: settings.timezones.filter((t) => t.code !== code),
  });
}

/**
 * Resolve effective timezone for a request/user:
 * 1) Valid user-provided IANA timezone (browser / user location)
 * 2) Admin global default timezone (default: Asia/Jakarta)
 * 3) UTC
 */
export async function resolveEffectiveTimezone(userTimezone?: string | null): Promise<string> {
  const candidate = typeof userTimezone === "string" ? userTimezone.trim() : "";
  if (candidate && isValidIanaTimezone(candidate)) {
    return candidate;
  }
  try {
    const { settings } = await getTimezoneSettings();
    if (isValidIanaTimezone(settings.defaultTimezone)) return settings.defaultTimezone;
  } catch {
    // ignore and fall back safely
  }
  return DEFAULT_TIMEZONE_CODE;
}
