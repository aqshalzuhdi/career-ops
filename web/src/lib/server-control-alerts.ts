import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { decryptServerSecret, encryptServerSecret } from "@/lib/server-control-store";

export interface AlertThresholds {
  cpuPct: number;
  ramPct: number;
  diskPct: number;
  notifyNodeOffline: boolean;
  notifyDbOffline: boolean;
  notifyDeploy: boolean;
  notifyBackupFailed: boolean;
  cooldownSec: number;
}

export interface ServerControlAlertsConfig {
  enabled: boolean;
  telegramEnabled: boolean;
  telegramBotTokenEnc?: string;
  telegramChatId: string;
  discordEnabled: boolean;
  discordWebhookUrlEnc?: string;
  webhookEnabled: boolean;
  webhookUrlEnc?: string;
  thresholds: AlertThresholds;
  updatedAt?: string;
}

export interface PublicServerControlAlertsConfig {
  enabled: boolean;
  telegramEnabled: boolean;
  hasTelegramBotToken: boolean;
  telegramChatId: string;
  discordEnabled: boolean;
  hasDiscordWebhookUrl: boolean;
  webhookEnabled: boolean;
  hasWebhookUrl: boolean;
  thresholds: AlertThresholds;
  updatedAt?: string;
}

export interface AlertHistoryEntry {
  id: string;
  ts: string;
  severity: "info" | "warn" | "critical";
  eventKey: string;
  title: string;
  message: string;
  deliveredTo: string[];
  errors: string[];
}

export interface AlertEventPayload {
  severity: "info" | "warn" | "critical";
  eventKey: string;
  title: string;
  message: string;
  force?: boolean;
}

const DEFAULT_THRESHOLDS: AlertThresholds = {
  cpuPct: 85,
  ramPct: 85,
  diskPct: 90,
  notifyNodeOffline: true,
  notifyDbOffline: true,
  notifyDeploy: true,
  notifyBackupFailed: true,
  cooldownSec: 300,
};

const lastSentByKey = new Map<string, number>();
let cooldownsLoaded = false;

function getCooldownsPath(): string {
  return path.join(resolveDataRoot(), ".career-ops-web", "server-control-alerts-cooldowns.json");
}

function loadCooldownsOnce(): void {
  if (cooldownsLoaded) return;
  cooldownsLoaded = true;
  const fp = getCooldownsPath();
  if (!fs.existsSync(fp)) return;
  try {
    const raw = JSON.parse(fs.readFileSync(fp, "utf8")) as Record<string, number>;
    for (const [k, v] of Object.entries(raw || {})) {
      if (Number.isFinite(v)) lastSentByKey.set(k, v);
    }
  } catch {
  }
}

function persistCooldowns(): void {
  try {
    const fp = getCooldownsPath();
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    const obj = Object.fromEntries(lastSentByKey.entries());
    const tmp = `${fp}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(obj), { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, fp);
  } catch {
  }
}

function resolveDataRoot(): string {
  return process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
}

function getAlertsConfigPath(): string {
  return path.join(resolveDataRoot(), ".career-ops-web", "server-control-alerts.json");
}

function getAlertsHistoryPath(): string {
  return path.join(resolveDataRoot(), ".career-ops-web", "server-control-alerts-history.json");
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function readAlertsConfig(): ServerControlAlertsConfig {
  const fp = getAlertsConfigPath();
  if (!fs.existsSync(fp)) {
    return {
      enabled: false,
      telegramEnabled: false,
      telegramChatId: "",
      discordEnabled: false,
      webhookEnabled: false,
      thresholds: { ...DEFAULT_THRESHOLDS },
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, "utf8")) as Partial<ServerControlAlertsConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      telegramEnabled: Boolean(parsed.telegramEnabled),
      telegramBotTokenEnc: typeof parsed.telegramBotTokenEnc === "string" ? parsed.telegramBotTokenEnc : undefined,
      telegramChatId: typeof parsed.telegramChatId === "string" ? parsed.telegramChatId.trim() : "",
      discordEnabled: Boolean(parsed.discordEnabled),
      discordWebhookUrlEnc: typeof parsed.discordWebhookUrlEnc === "string" ? parsed.discordWebhookUrlEnc : undefined,
      webhookEnabled: Boolean(parsed.webhookEnabled),
      webhookUrlEnc: typeof parsed.webhookUrlEnc === "string" ? parsed.webhookUrlEnc : undefined,
      thresholds: {
        cpuPct: clampInt(parsed.thresholds?.cpuPct, 85, 30, 99),
        ramPct: clampInt(parsed.thresholds?.ramPct, 85, 30, 99),
        diskPct: clampInt(parsed.thresholds?.diskPct, 90, 40, 99),
        notifyNodeOffline: parsed.thresholds?.notifyNodeOffline !== false,
        notifyDbOffline: parsed.thresholds?.notifyDbOffline !== false,
        notifyDeploy: parsed.thresholds?.notifyDeploy !== false,
        notifyBackupFailed: parsed.thresholds?.notifyBackupFailed !== false,
        cooldownSec: clampInt(parsed.thresholds?.cooldownSec, 300, 30, 86400),
      },
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : undefined,
    };
  } catch {
    return {
      enabled: false,
      telegramEnabled: false,
      telegramChatId: "",
      discordEnabled: false,
      webhookEnabled: false,
      thresholds: { ...DEFAULT_THRESHOLDS },
    };
  }
}

export function toPublicAlertsConfig(cfg: ServerControlAlertsConfig): PublicServerControlAlertsConfig {
  return {
    enabled: cfg.enabled,
    telegramEnabled: cfg.telegramEnabled,
    hasTelegramBotToken: Boolean(cfg.telegramBotTokenEnc),
    telegramChatId: cfg.telegramChatId,
    discordEnabled: cfg.discordEnabled,
    hasDiscordWebhookUrl: Boolean(cfg.discordWebhookUrlEnc),
    webhookEnabled: cfg.webhookEnabled,
    hasWebhookUrl: Boolean(cfg.webhookUrlEnc),
    thresholds: cfg.thresholds,
    updatedAt: cfg.updatedAt,
  };
}

export function writeAlertsConfig(input: {
  enabled?: boolean;
  telegramEnabled?: boolean;
  telegramBotToken?: string;
  clearTelegramBotToken?: boolean;
  telegramChatId?: string;
  discordEnabled?: boolean;
  discordWebhookUrl?: string;
  clearDiscordWebhookUrl?: boolean;
  webhookEnabled?: boolean;
  webhookUrl?: string;
  clearWebhookUrl?: boolean;
  thresholds?: Partial<AlertThresholds>;
}): ServerControlAlertsConfig {
  const prev = readAlertsConfig();
  const next: ServerControlAlertsConfig = {
    enabled: input.enabled ?? prev.enabled,
    telegramEnabled: input.telegramEnabled ?? prev.telegramEnabled,
    telegramBotTokenEnc: input.clearTelegramBotToken
      ? undefined
      : input.telegramBotToken?.trim()
        ? encryptServerSecret(input.telegramBotToken.trim())
        : prev.telegramBotTokenEnc,
    telegramChatId:
      typeof input.telegramChatId === "string" ? input.telegramChatId.trim() : prev.telegramChatId,
    discordEnabled: input.discordEnabled ?? prev.discordEnabled,
    discordWebhookUrlEnc: input.clearDiscordWebhookUrl
      ? undefined
      : input.discordWebhookUrl?.trim()
        ? encryptServerSecret(input.discordWebhookUrl.trim())
        : prev.discordWebhookUrlEnc,
    webhookEnabled: input.webhookEnabled ?? prev.webhookEnabled,
    webhookUrlEnc: input.clearWebhookUrl
      ? undefined
      : input.webhookUrl?.trim()
        ? encryptServerSecret(input.webhookUrl.trim())
        : prev.webhookUrlEnc,
    thresholds: {
      cpuPct: clampInt(input.thresholds?.cpuPct ?? prev.thresholds.cpuPct, 85, 30, 99),
      ramPct: clampInt(input.thresholds?.ramPct ?? prev.thresholds.ramPct, 85, 30, 99),
      diskPct: clampInt(input.thresholds?.diskPct ?? prev.thresholds.diskPct, 90, 40, 99),
      notifyNodeOffline: input.thresholds?.notifyNodeOffline ?? prev.thresholds.notifyNodeOffline,
      notifyDbOffline: input.thresholds?.notifyDbOffline ?? prev.thresholds.notifyDbOffline,
      notifyDeploy: input.thresholds?.notifyDeploy ?? prev.thresholds.notifyDeploy,
      notifyBackupFailed: input.thresholds?.notifyBackupFailed ?? prev.thresholds.notifyBackupFailed,
      cooldownSec: clampInt(input.thresholds?.cooldownSec ?? prev.thresholds.cooldownSec, 300, 30, 86400),
    },
    updatedAt: new Date().toISOString(),
  };

  const fp = getAlertsConfigPath();
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const tmp = `${fp}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, fp);
  return next;
}

export function listAlertHistory(limit = 30): AlertHistoryEntry[] {
  const fp = getAlertsHistoryPath();
  if (!fs.existsSync(fp)) return [];
  try {
    const arr = JSON.parse(fs.readFileSync(fp, "utf8")) as AlertHistoryEntry[];
    return Array.isArray(arr) ? arr.slice(0, limit) : [];
  } catch {
    return [];
  }
}

function appendAlertHistory(entry: AlertHistoryEntry): void {
  const fp = getAlertsHistoryPath();
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  const prev = listAlertHistory(99);
  const next = [entry, ...prev].slice(0, 100);
  const tmp = `${fp}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, fp);
}

function isSafeHttpsUrl(raw: string): boolean {
  return raw.startsWith("https://") || raw.startsWith("http://");
}

export async function sendAlertNotification(event: AlertEventPayload): Promise<AlertHistoryEntry> {
  const cfg = readAlertsConfig();
  const deliveredTo: string[] = [];
  const errors: string[] = [];
  loadCooldownsOnce();
  const now = Date.now();

  if (!event.force) {
    if (!cfg.enabled) {
      return {
        id: crypto.randomUUID(),
        ts: new Date(now).toISOString(),
        severity: event.severity,
        eventKey: event.eventKey,
        title: event.title,
        message: event.message,
        deliveredTo,
        errors: ["Alerting disabled."],
      };
    }
    const last = lastSentByKey.get(event.eventKey) || 0;
    if (now - last < cfg.thresholds.cooldownSec * 1000) {
      return {
        id: crypto.randomUUID(),
        ts: new Date(now).toISOString(),
        severity: event.severity,
        eventKey: event.eventKey,
        title: event.title,
        message: event.message,
        deliveredTo,
        errors: ["Suppressed by cooldown."],
      };
    }
  }

  const formattedText = `[${event.severity.toUpperCase()}] ${event.title}\n${event.message}\n${new Date(now).toISOString()}`;

  if (cfg.telegramEnabled && cfg.telegramBotTokenEnc && cfg.telegramChatId) {
    const token = decryptServerSecret(cfg.telegramBotTokenEnc);
    if (token) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: cfg.telegramChatId, text: formattedText }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) deliveredTo.push("telegram");
        else errors.push(`telegram HTTP ${res.status}`);
      } catch (err) {
        errors.push(`telegram: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  if (cfg.discordEnabled && cfg.discordWebhookUrlEnc) {
    const url = decryptServerSecret(cfg.discordWebhookUrlEnc);
    if (url && isSafeHttpsUrl(url)) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: formattedText.slice(0, 1900) }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok || res.status === 204) deliveredTo.push("discord");
        else errors.push(`discord HTTP ${res.status}`);
      } catch (err) {
        errors.push(`discord: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  if (cfg.webhookEnabled && cfg.webhookUrlEnc) {
    const url = decryptServerSecret(cfg.webhookUrlEnc);
    if (url && isSafeHttpsUrl(url)) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "career-ops-server-control",
            severity: event.severity,
            eventKey: event.eventKey,
            title: event.title,
            message: event.message,
            ts: new Date(now).toISOString(),
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) deliveredTo.push("webhook");
        else errors.push(`webhook HTTP ${res.status}`);
      } catch (err) {
        errors.push(`webhook: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  if (deliveredTo.length > 0) { lastSentByKey.set(event.eventKey, now); persistCooldowns(); }

  const entry: AlertHistoryEntry = {
    id: crypto.randomUUID(),
    ts: new Date(now).toISOString(),
    severity: event.severity,
    eventKey: event.eventKey,
    title: event.title,
    message: event.message,
    deliveredTo,
    errors,
  };
  appendAlertHistory(entry);
  return entry;
}

export async function evaluateTelemetryAlerts(
  nodeId: string,
  telemetry: { cpuUsagePct?: number; usedMemPct?: number; diskUsedPct?: number },
): Promise<void> {
  const cfg = readAlertsConfig();
  if (!cfg.enabled) return;
  const checks: Array<{ key: string; label: string; value: number; limit: number }> = [
    { key: "cpu", label: "CPU", value: Number(telemetry.cpuUsagePct || 0), limit: cfg.thresholds.cpuPct },
    { key: "ram", label: "RAM", value: Number(telemetry.usedMemPct || 0), limit: cfg.thresholds.ramPct },
    { key: "disk", label: "Disk", value: Number(telemetry.diskUsedPct || 0), limit: cfg.thresholds.diskPct },
  ];
  for (const c of checks) {
    if (c.value >= c.limit) {
      await sendAlertNotification({
        severity: c.value >= 95 ? "critical" : "warn",
        eventKey: `threshold:${nodeId}:${c.key}`,
        title: `${c.label} High on ${nodeId} (${Math.round(c.value)}%)`,
        message: `${c.label} usage reached ${c.value.toFixed(1)}% (threshold: ${c.limit}%).`,
      });
    }
  }
}

export async function evaluateConnectivityAlerts(opts: {
  offlineNodes?: string[];
  offlineDatabases?: string[];
}): Promise<void> {
  const cfg = readAlertsConfig();
  if (!cfg.enabled) return;
  if (cfg.thresholds.notifyNodeOffline) {
    for (const nodeId of opts.offlineNodes || []) {
      await sendAlertNotification({
        severity: "critical",
        eventKey: `node_offline:${nodeId}`,
        title: `Node Offline: ${nodeId}`,
        message: `Cluster node "${nodeId}" is unreachable or heartbeat timed out.`,
      });
    }
  }
  if (cfg.thresholds.notifyDbOffline) {
    for (const dbId of opts.offlineDatabases || []) {
      await sendAlertNotification({
        severity: "critical",
        eventKey: `db_offline:${dbId}`,
        title: `Database Offline: ${dbId}`,
        message: `Database profile "${dbId}" failed live reachability check.`,
      });
    }
  }
}
