import fs from "node:fs";
import path from "node:path";

export const ALLOWED_ENV_FILES = [
  ".env.local",
  ".env.mysql",
  ".env.agent",
  ".env.u3",
  ".env.cf-failover",
] as const;

export type AllowedEnvFile = (typeof ALLOWED_ENV_FILES)[number];

export interface EnvEntryView {
  key: string;
  maskedValue: string;
  isSecret: boolean;
  length: number;
}

const SECRET_KEY_RE = /(SECRET|KEY|TOKEN|PASSWORD|PASS|URL|DSN|URI|CREDENTIAL)/i;
const ENV_KEY_RE = /^[A-Z_][A-Z0-9_]*$/;

export function isAllowedEnvFile(raw: string): raw is AllowedEnvFile {
  return (ALLOWED_ENV_FILES as readonly string[]).includes(raw);
}

function resolveRepoRoot(): string {
  const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim();
  if (dataRoot) return dataRoot;
  return path.resolve(process.cwd(), "..");
}

function resolveEnvPath(fileKey: AllowedEnvFile): string {
  const root = resolveRepoRoot();
  if (fileKey === ".env.local") {
    const webEnv = path.join(root, "web", ".env.local");
    if (fs.existsSync(webEnv)) return webEnv;
    const cwdEnv = path.join(process.cwd(), ".env.local");
    if (fs.existsSync(cwdEnv)) return cwdEnv;
    return webEnv;
  }
  return path.join(root, fileKey);
}

function resolveBackupDir(): string {
  const dir = path.join(resolveRepoRoot(), ".career-ops-web", "env-backups");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function parseEnvContent(content: string): Array<{ key: string; value: string }> {
  const rows: Array<{ key: string; value: string }> = [];
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx <= 0) continue;
    const key = trimmed.slice(0, idx).trim();
    if (!ENV_KEY_RE.test(key)) continue;
    let value = trimmed.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    rows.push({ key, value });
  }
  return rows;
}

function maskEnvValue(key: string, value: string): { maskedValue: string; isSecret: boolean } {
  const isSecret = SECRET_KEY_RE.test(key);
  if (!value) return { maskedValue: "", isSecret };
  if (!isSecret) return { maskedValue: value, isSecret: false };
  if (value.length <= 6) return { maskedValue: "••••••", isSecret: true };
  return {
    maskedValue: `${value.slice(0, 2)}••••••${value.slice(-2)}`,
    isSecret: true,
  };
}

export function readMaskedEnvEntries(fileKey: AllowedEnvFile): {
  file: AllowedEnvFile;
  exists: boolean;
  entries: EnvEntryView[];
  backups: string[];
} {
  const fp = resolveEnvPath(fileKey);
  const exists = fs.existsSync(fp);
  const entries: EnvEntryView[] = exists
    ? parseEnvContent(fs.readFileSync(fp, "utf8")).map(({ key, value }) => {
        const { maskedValue, isSecret } = maskEnvValue(key, value);
        return { key, maskedValue, isSecret, length: value.length };
      })
    : [];
  return {
    file: fileKey,
    exists,
    entries,
    backups: listEnvBackups(fileKey),
  };
}

export function listEnvBackups(fileKey: AllowedEnvFile): string[] {
  const dir = resolveBackupDir();
  const prefix = `${fileKey}.bak.`;
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(prefix))
    .sort()
    .reverse()
    .slice(0, 20);
}

export function saveEnvEntries(
  fileKey: AllowedEnvFile,
  updates: Record<string, string | null>,
): { file: AllowedEnvFile; backupName: string | null; updatedKeys: string[] } {
  const fp = resolveEnvPath(fileKey);
  fs.mkdirSync(path.dirname(fp), { recursive: true });

  let backupName: string | null = null;
  const existingMap = new Map<string, string>();
  if (fs.existsSync(fp)) {
    const raw = fs.readFileSync(fp, "utf8");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    backupName = `${fileKey}.bak.${stamp}`;
    fs.writeFileSync(path.join(resolveBackupDir(), backupName), raw, { encoding: "utf8", mode: 0o600 });
    for (const row of parseEnvContent(raw)) {
      existingMap.set(row.key, row.value);
    }
  }

  const updatedKeys: string[] = [];
  for (const [rawKey, rawVal] of Object.entries(updates)) {
    const key = rawKey.trim();
    if (!ENV_KEY_RE.test(key)) {
      throw new Error(`Invalid env key name: ${key}`);
    }
    if (rawVal === null) {
      existingMap.delete(key);
      updatedKeys.push(`-${key}`);
    } else if (typeof rawVal === "string") {
      if (rawVal.includes("\n") || rawVal.includes("\r")) {
        throw new Error(`Newlines are not allowed in env value for ${key}.`);
      }
      existingMap.set(key, rawVal);
      updatedKeys.push(key);
    }
  }

  const lines = Array.from(existingMap.entries()).map(([k, v]) => {
    const needsQuotes = /\s|#|=|"|'/.test(v);
    const serialized = needsQuotes ? `"${v.replace(/"/g, '\\"')}"` : v;
    return `${k}=${serialized}`;
  });
  const tmp = `${fp}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, `${lines.join("\n")}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, fp);
  return { file: fileKey, backupName, updatedKeys };
}

export function restoreEnvBackup(fileKey: AllowedEnvFile, backupName: string): { restored: string } {
  const cleanName = path.basename(backupName);
  const expectedPrefix = `${fileKey}.bak.`;
  if (!cleanName.startsWith(expectedPrefix) || cleanName !== backupName) {
    throw new Error("Invalid backup filename.");
  }
  const backupPath = path.join(resolveBackupDir(), cleanName);
  if (!fs.existsSync(backupPath)) {
    throw new Error("Backup file not found.");
  }
  const content = fs.readFileSync(backupPath, "utf8");
  const fp = resolveEnvPath(fileKey);
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const tmp = `${fp}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, content, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, fp);
  return { restored: cleanName };
}
