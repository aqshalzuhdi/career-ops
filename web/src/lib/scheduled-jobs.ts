import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { recordErrorLog } from "@/lib/error-logger";
import { downloadScheduledJobsBackupFromU3, uploadScheduledJobsBackupToU3 } from "@/lib/u3-storage";
import { careerOpsRoot } from "@/lib/career-ops";
import { DEFAULT_FILTERS, parseExplorePatch, type ExploreFilters } from "@/lib/explore";
import {
  isSafeScheduledId,
  readScheduledStore,
  withScheduledStore,
} from "./scheduled-jobs-store.mjs";
import { cadenceReachesWeekdays, cleanEvery as cleanCadence, cleanWeekdays, nextScheduledRun } from "./scheduled-cadence.mjs";
import { assertScheduledJobBody } from "./scheduled-job-input.mjs";
import { scheduledStorePath } from "./scheduled-runner-path.mjs";
import { validateSafeExternalUrl } from "./portal-vault-crypto.mjs";

export type JobStatus = "active" | "paused" | "deleted";
export type ScanEngine = "full" | "portals" | "vault" | "hybrid";
export type ScheduleUnit = "minutes" | "hours" | "days";

export type PortalSelection = {
  mode: "all_enabled" | "selected";
  portalIds?: string[];
};

export type ExtractionStats = {
  recordsFound?: number;
  recordsValid?: number;
  recordsInserted?: number;
  recordsSkipped?: number;
  recordsFailed?: number;
};

export type WebhookStats = {
  eventsCreated?: number;
  eventsDelivered?: number;
  eventsFailed?: number;
  eventsPending?: number;
};

export type WebhookHeadingRule = {
  sectionType: string;
  itemType?: string;
  title: string;
  aliases: string[];
};

export type ScheduledJobWebhookTransform = {
  normalizer?: {
    mode?: "strict_heading" | "single_description" | "off";
    bulletDelimiters?: string[];
    applicationTriggers?: string[];
    headings?: WebhookHeadingRule[];
    fallbackSection?: {
      sectionType: string;
      title: string;
    };
  };
  mapper?: {
    splitUrlArray?: boolean;
    mapCustomCategory?: boolean;
    flattenCustom?: boolean;
    urlExtractRules?: Array<{
      targetField: string;
      matchType: "prefix" | "contains" | "regex";
      pattern: string;
      stripPrefix?: string;
      pick?: "first" | "all";
      stripQuery?: boolean;
    }>;
    nestedMappings?: Record<string, string>;
    fieldTypes?: Record<string, "string" | "number" | "boolean" | "iso_date" | "first_string" | "array">;
    sectionSchema?: Record<string, string>;
    fieldRenames?: Record<string, string>;
    includeFields?: string[];
    staticFields?: Record<string, string | number | boolean>;
  };
};

export type ScheduledJobWebhook = {
  enabled: boolean;
  profileId?: string;
  callbackUrl: string;
  callbackTokenSecretRef?: string;
  hasCallbackToken?: boolean;
  deliveryMode: "per_run" | "per_job";
  matchPolicy: "new_only" | "all_matches";
  notifyOnEmpty: boolean;
  transform?: ScheduledJobWebhookTransform;
};

export type ScheduledJobNotifications = {
  webhook?: ScheduledJobWebhook;
};

export type ScheduledJob = {
  id: string;
  name: string;
  status: JobStatus;
  engine: ScanEngine;
  customPortals?: string[];
  portalSelection?: PortalSelection;
  usePortalConfig?: boolean;
  notifications?: ScheduledJobNotifications;
  filters: ExploreFilters;
  timezone: string;
  startAt: string;
  nextRunAt?: string;
  every: number;
  unit: ScheduleUnit;
  /** Scan time limit in minutes; absent = the runner's default. */
  scanTimeoutMinutes?: number;
  /** Days the job may run, 0 = Sunday, on its timezone's calendar. Absent = every day. */
  weekdays?: number[];
  createdAt: string;
  updatedAt: string;
  lastRunAt?: string;
  lastError?: string;
  rolesFoundCount?: number;
};

export type BatchStats = {
  companies?: number;
  boards?: number;
  found?: number;
  filteredTitle?: number;
  filteredLocation?: number;
  dupes?: number;
  newAdded?: number;
  errors?: number;
  boardsFailed?: number;
};

export type MatchedJobSummary = {
  title: string;
  company?: string;
  url: string;
  location?: string;
};

export type JobRun = {
  id: string;
  jobId: string;
  at: string;
  durationMs?: number;
  state: "queued" | "running" | "success" | "failed" | "cancelled";
  attempt: number;
  message?: string;
  rolesFound?: number;
  engine?: ScanEngine;
  extractionStats?: ExtractionStats;
  batchStats?: BatchStats;
  scannedPortals?: string[];
  matchedJobs?: MatchedJobSummary[];
  webhookStats?: WebhookStats;
};

type QueueItem = { id: string; jobId: string; queuedAt: string };
type Store = { jobs: ScheduledJob[]; runs: JobRun[]; queue: QueueItem[] };
type JobFields = Pick<ScheduledJob, "name" | "engine" | "customPortals" | "portalSelection" | "usePortalConfig" | "notifications" | "filters" | "timezone" | "startAt" | "every" | "unit" | "scanTimeoutMinutes" | "weekdays">;

export class ScheduledJobValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduledJobValidationError";
  }
}

const storeFile = () => scheduledStorePath(careerOpsRoot());

function read(): Store {
  return readScheduledStore(storeFile()) as Store;
}

function cleanUnit(value: unknown, fallback: ScheduleUnit): ScheduleUnit {
  if (value === undefined) return fallback;
  if (value === "minutes" || value === "hours" || value === "days") return value;
  throw new ScheduledJobValidationError("Invalid schedule unit.");
}

function cleanEvery(value: unknown, unit: ScheduleUnit, fallback: number): number {
  try {
    return cleanCadence(value, unit, fallback);
  } catch (error) {
    throw new ScheduledJobValidationError(error instanceof Error ? error.message : "Invalid cadence.");
  }
}

function cleanStartAt(value: unknown, fallback: string): string {
  if (value !== undefined && typeof value !== "string" && typeof value !== "number") throw new ScheduledJobValidationError("Invalid start time.");
  const parsed = new Date(typeof value === "string" || typeof value === "number" ? value : fallback);
  if (Number.isNaN(parsed.getTime())) throw new ScheduledJobValidationError("Invalid start time.");
  return parsed.toISOString();
}

function validateTimezone(value: string): string {
  try { new Intl.DateTimeFormat("en-US", { timeZone: value }).format(); } catch { throw new ScheduledJobValidationError("Invalid timezone."); }
  return value;
}

export function parseScheduledJobInput(raw: unknown, base?: ScheduledJob): JobFields {
  let input: Record<string, unknown>;
  try {
    input = assertScheduledJobBody(raw) as Record<string, unknown>;
  } catch (error) {
    throw new ScheduledJobValidationError(error instanceof Error ? error.message : "Scheduled job body must be an object.");
  }
  const fallbackName = base?.name || "Scheduled scan";
  const name = String(input.name ?? fallbackName).trim().slice(0, 80) || fallbackName;
  const allowedEngines = new Set(["portals", "full", "vault", "hybrid"]);
  if (input.engine !== undefined && !allowedEngines.has(String(input.engine))) throw new ScheduledJobValidationError("Invalid scan engine.");
  const engine: ScanEngine = (typeof input.engine === "string" && allowedEngines.has(input.engine) ? input.engine : base?.engine || "full") as ScanEngine;
  let customPortals: string[] | undefined = base?.customPortals;
  if (input.customPortals !== undefined) {
    const rawList = Array.isArray(input.customPortals)
      ? input.customPortals
      : typeof input.customPortals === "string"
        ? input.customPortals.split(/\r?\n/)
        : [];
    const cleaned: string[] = [];
    for (const entry of rawList) {
      const trimmed = String(entry ?? "").trim();
      if (!trimmed) continue;
      const check = validateSafeExternalUrl(trimmed, { allowPrivate: process.env.CAREER_OPS_ALLOW_PRIVATE_WEBHOOKS === "1" }) as { ok: boolean; url?: string; error?: string };
      if (!check.ok || !check.url) {
        throw new ScheduledJobValidationError(`Invalid custom portal URL: ${check.error || trimmed}`);
      }
      if (!cleaned.includes(check.url)) cleaned.push(check.url);
      if (cleaned.length >= 20) break;
    }
    customPortals = cleaned.length > 0 ? cleaned : undefined;
  }
  let portalSelection: PortalSelection | undefined = engine === "portals" ? base?.portalSelection : undefined;
  if (input.portalSelection !== undefined) {
    if (engine !== "portals") {
      portalSelection = undefined;
    } else if (input.portalSelection === null) {
      portalSelection = { mode: "all_enabled" };
    } else if (typeof input.portalSelection === "object" && !Array.isArray(input.portalSelection)) {
      const ps = input.portalSelection as Record<string, unknown>;
      const mode = ps.mode === "selected" ? "selected" : "all_enabled";
      if (mode === "selected") {
        const rawIds = Array.isArray(ps.portalIds) ? ps.portalIds : [];
        const uniqueIds = [...new Set(rawIds.map((v) => String(v ?? "").trim()).filter((v) => /^[a-zA-Z0-9_-]{3,80}$/.test(v)))];
        if (uniqueIds.length === 0) {
          throw new ScheduledJobValidationError("Select at least one enabled portal when mode is selected.");
        }
        portalSelection = { mode: "selected", portalIds: uniqueIds.slice(0, 100) };
      } else {
        portalSelection = { mode: "all_enabled" };
      }
    } else {
      throw new ScheduledJobValidationError("Invalid portalSelection format.");
    }
  }
  let notifications: ScheduledJobNotifications | undefined = base?.notifications;
  if (input.notifications !== undefined && input.notifications !== null) {
    if (typeof input.notifications !== "object" || Array.isArray(input.notifications)) {
      throw new ScheduledJobValidationError("Invalid notifications object.");
    }
    const notif = input.notifications as Record<string, unknown>;
    if (notif.webhook !== undefined) {
      if (notif.webhook === null) {
        notifications = { ...notifications, webhook: undefined };
      } else if (typeof notif.webhook === "object" && !Array.isArray(notif.webhook)) {
        const wh = notif.webhook as Record<string, unknown>;
        const enabled = wh.enabled === true;
        const rawProfileId = wh.profileId === null ? "" : String(wh.profileId ?? base?.notifications?.webhook?.profileId ?? "").trim();
        const profileId = /^[a-zA-Z0-9_-]{3,64}$/.test(rawProfileId) ? rawProfileId : undefined;
        const rawUrl = String(wh.callbackUrl ?? base?.notifications?.webhook?.callbackUrl ?? "").trim();
        let callbackUrl = rawUrl;
        if (enabled && (rawUrl || !profileId)) {
          const check = validateSafeExternalUrl(rawUrl, { allowPrivate: process.env.CAREER_OPS_ALLOW_PRIVATE_CALLBACK === "1" }) as { ok: boolean; url?: string; error?: string };
          if (!check.ok || !check.url) {
            throw new ScheduledJobValidationError(`Invalid webhook callback URL: ${check.error || "URL not allowed"}`);
          }
          callbackUrl = check.url;
        }
        const clearToken = wh.clearCallbackToken === true;
        const incomingToken = typeof wh.callbackToken === "string" ? wh.callbackToken.trim() : "";
        let secretRef = clearToken ? undefined : base?.notifications?.webhook?.callbackTokenSecretRef;
        if (incomingToken) {
          secretRef = `tok_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
        }
        let transform: ScheduledJobWebhookTransform | undefined = base?.notifications?.webhook?.transform;
        if (wh.transform !== undefined) {
          if (wh.transform === null) {
            transform = undefined;
          } else if (typeof wh.transform === "object" && !Array.isArray(wh.transform)) {
            const rawTransform = wh.transform as Record<string, unknown>;
            const nextTransform: ScheduledJobWebhookTransform = {};
            if (rawTransform.normalizer && typeof rawTransform.normalizer === "object" && !Array.isArray(rawTransform.normalizer)) {
              const n = rawTransform.normalizer as Record<string, unknown>;
              const mode = n.mode === "single_description" || n.mode === "off" ? n.mode : "strict_heading";
              nextTransform.normalizer = {
                mode,
                ...(Array.isArray(n.bulletDelimiters)
                  ? { bulletDelimiters: n.bulletDelimiters.map((v) => String(v ?? "")).filter(Boolean).slice(0, 12) }
                  : {}),
                ...(Array.isArray(n.applicationTriggers)
                  ? { applicationTriggers: n.applicationTriggers.map((v) => String(v ?? "")).filter(Boolean).slice(0, 24) }
                  : {}),
                ...(Array.isArray(n.headings)
                  ? {
                      headings: n.headings
                        .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === "object" && !Array.isArray(h)))
                        .slice(0, 20)
                        .map((h) => ({
                          sectionType: String(h.sectionType ?? h.section_type ?? "").trim().slice(0, 64),
                          title: String(h.title ?? "").trim().slice(0, 100),
                          aliases: Array.isArray(h.aliases)
                            ? h.aliases.map((a) => String(a ?? "").trim()).filter(Boolean).slice(0, 20)
                            : [],
                        }))
                        .filter((h) => h.sectionType && h.title && h.aliases.length > 0),
                    }
                  : {}),
                ...(n.fallbackSection && typeof n.fallbackSection === "object" && !Array.isArray(n.fallbackSection)
                  ? {
                      fallbackSection: {
                        sectionType: String((n.fallbackSection as Record<string, unknown>).sectionType ?? "description").trim().slice(0, 64) || "description",
                        title: String((n.fallbackSection as Record<string, unknown>).title ?? "Deskripsi Pekerjaan").trim().slice(0, 100) || "Deskripsi Pekerjaan",
                      },
                    }
                  : {}),
              };
            }
            if (rawTransform.mapper && typeof rawTransform.mapper === "object" && !Array.isArray(rawTransform.mapper)) {
              const m = rawTransform.mapper as Record<string, unknown>;
              const forbidden = new Set(["__proto__", "constructor", "prototype"]);
              const safeKey = (k: string) => /^[a-zA-Z0-9_.-]{1,64}$/.test(k) && !forbidden.has(k);
              const fieldRenames: Record<string, string> = {};
              if (m.fieldRenames && typeof m.fieldRenames === "object" && !Array.isArray(m.fieldRenames)) {
                for (const [fk, tk] of Object.entries(m.fieldRenames as Record<string, unknown>).slice(0, 30)) {
                  const target = String(tk ?? "").trim();
                  if (safeKey(fk) && safeKey(target)) fieldRenames[fk] = target;
                }
              }
              const staticFields: Record<string, string | number | boolean> = {};
              if (m.staticFields && typeof m.staticFields === "object" && !Array.isArray(m.staticFields)) {
                for (const [sk, sv] of Object.entries(m.staticFields as Record<string, unknown>).slice(0, 30)) {
                  if (!safeKey(sk) || sv === null || sv === undefined || typeof sv === "object") continue;
                  staticFields[sk] = typeof sv === "boolean" || typeof sv === "number" ? sv : String(sv).trim().slice(0, 200);
                }
              }
              const includeFields = Array.isArray(m.includeFields)
                ? [...new Set(m.includeFields.map((v) => String(v ?? "").trim()).filter(safeKey))].slice(0, 40)
                : undefined;
              const safePath = (k: string) => /^[a-zA-Z0-9_.-]{1,128}$/.test(k) && !k.split(".").some((seg) => forbidden.has(seg) || !seg);
              const nestedMappings: Record<string, string> = {};
              if (m.nestedMappings && typeof m.nestedMappings === "object" && !Array.isArray(m.nestedMappings)) {
                for (const [fk, tk] of Object.entries(m.nestedMappings as Record<string, unknown>).slice(0, 30)) {
                  const target = String(tk ?? "").trim();
                  if (safePath(fk) && safePath(target)) nestedMappings[fk] = target;
                }
              }
              const allowedTypes = new Set(["string", "number", "boolean", "iso_date", "first_string", "array"]);
              const fieldTypes: Record<string, "string" | "number" | "boolean" | "iso_date" | "first_string" | "array"> = {};
              if (m.fieldTypes && typeof m.fieldTypes === "object" && !Array.isArray(m.fieldTypes)) {
                for (const [fk, tv] of Object.entries(m.fieldTypes as Record<string, unknown>).slice(0, 30)) {
                  const ct = String(tv ?? "").trim().toLowerCase();
                  if (safePath(fk) && allowedTypes.has(ct)) fieldTypes[fk] = ct as "string" | "number" | "boolean" | "iso_date" | "first_string" | "array";
                }
              }
              const sectionSchema: Record<string, string> = {};
              if (m.sectionSchema && typeof m.sectionSchema === "object" && !Array.isArray(m.sectionSchema)) {
                for (const [sk, sv] of Object.entries(m.sectionSchema as Record<string, unknown>).slice(0, 12)) {
                  const target = String(sv ?? "").trim();
                  if (safeKey(sk) && safeKey(target)) sectionSchema[sk] = target;
                }
              }
              nextTransform.mapper = {
                splitUrlArray: m.splitUrlArray !== false,
                mapCustomCategory: m.mapCustomCategory !== false,
                ...(Object.keys(nestedMappings).length > 0 ? { nestedMappings } : {}),
                ...(Object.keys(fieldTypes).length > 0 ? { fieldTypes } : {}),
                ...(Object.keys(sectionSchema).length > 0 ? { sectionSchema } : {}),
                ...(Object.keys(fieldRenames).length > 0 ? { fieldRenames } : {}),
                ...(includeFields && includeFields.length > 0 ? { includeFields } : {}),
                ...(Object.keys(staticFields).length > 0 ? { staticFields } : {}),
              };
            }
            transform = nextTransform;
          } else {
            throw new ScheduledJobValidationError("Invalid notifications.webhook.transform object.");
          }
        }
        notifications = {
          ...notifications,
          webhook: {
            enabled,
            ...(profileId ? { profileId } : {}),
            callbackUrl,
            ...(secretRef ? { callbackTokenSecretRef: secretRef } : {}),
            hasCallbackToken: Boolean(secretRef),
            deliveryMode: wh.deliveryMode === "per_job" ? "per_job" : "per_run",
            matchPolicy: wh.matchPolicy === "all_matches" ? "all_matches" : "new_only",
            notifyOnEmpty: wh.notifyOnEmpty === true,
            ...(transform ? { transform } : {}),
          },
        };
      } else {
        throw new ScheduledJobValidationError("Invalid notifications.webhook object.");
      }
    }
  }
  const unit = cleanUnit(input.unit, base?.unit || "hours");
  const every = cleanEvery(input.every, unit, base?.every || 1);
  const timezone = validateTimezone(String(input.timezone ?? base?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC")
    .trim()
    .slice(0, 80) || "UTC");
  const startAt = cleanStartAt(input.startAt, base?.startAt || new Date().toISOString());
  const usePortalConfig = input.usePortalConfig !== undefined ? input.usePortalConfig === true : base?.usePortalConfig;
  const filters = parseExplorePatch(
    (input.filters && typeof input.filters === "object" ? input.filters : {}) as Record<string, unknown>,
    base?.filters || DEFAULT_FILTERS,
  );
  let scanTimeoutMinutes: number | undefined = base?.scanTimeoutMinutes;
  if (input.scanTimeoutMinutes === null) scanTimeoutMinutes = undefined;
  else if (input.scanTimeoutMinutes !== undefined) {
    const minutes = Number(input.scanTimeoutMinutes);
    if (!Number.isFinite(minutes) || minutes <= 0) throw new ScheduledJobValidationError("Invalid scan time limit.");
    scanTimeoutMinutes = Math.min(600, Math.max(5, Math.round(minutes)));
  }
  let weekdays: number[] | undefined;
  try {
    weekdays = input.weekdays === undefined ? base?.weekdays : cleanWeekdays(input.weekdays);
  } catch (error) {
    throw new ScheduledJobValidationError(error instanceof Error ? error.message : "Invalid weekdays.");
  }

  if (!cadenceReachesWeekdays(startAt, every, unit, timezone, weekdays)) {
    throw new ScheduledJobValidationError("No run of this schedule falls on a selected day. Change the days or the repeat interval.");
  }

  return { name, engine, ...(customPortals ? { customPortals } : {}), ...(portalSelection ? { portalSelection } : {}), ...(usePortalConfig !== undefined ? { usePortalConfig } : {}), ...(notifications ? { notifications } : {}), unit, every, timezone, startAt, filters, ...(scanTimeoutMinutes ? { scanTimeoutMinutes } : {}), ...(weekdays ? { weekdays } : {}) };
}

export function listScheduledJobs(): Pick<Store, "jobs" | "runs"> {
  const store = read();
  return { jobs: store.jobs, runs: store.runs };
}

type MysqlJobRunRow = {
  id: string;
  job_id: string;
  status: string;
  roles_found: number;
  attempt: number;
  duration_ms: number | null;
  stdout_tail: string | null;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
};

export function mapMysqlJobRunRowToJobRun(row: MysqlJobRunRow): JobRun {
  let parsed: Record<string, unknown> = {};
  if (row.stdout_tail && row.stdout_tail.trim().startsWith("{")) {
    try {
      const obj = JSON.parse(row.stdout_tail.trim()) as Record<string, unknown>;
      if (obj && typeof obj === "object" && !Array.isArray(obj)) parsed = obj;
    } catch {
      parsed = {};
    }
  }
  const rawState = String(parsed.state || row.status || "success").toLowerCase();
  const state: JobRun["state"] =
    rawState === "failed" || rawState === "error"
      ? "failed"
      : rawState === "running"
        ? "running"
        : rawState === "cancelled"
          ? "cancelled"
          : "success";
  const rolesFound =
    typeof parsed.rolesFound === "number"
      ? parsed.rolesFound
      : typeof row.roles_found === "number"
        ? row.roles_found
        : 0;
  const run: JobRun = {
    id: String(row.id),
    jobId: String(row.job_id),
    at: String(row.finished_at || row.started_at || new Date().toISOString()),
    durationMs: typeof parsed.durationMs === "number" ? parsed.durationMs : Number(row.duration_ms || 0),
    state,
    attempt: Number(parsed.attempt || row.attempt || 1),
    message: String(parsed.message || row.error_message || ""),
    rolesFound,
  };
  if (parsed.batchStats && typeof parsed.batchStats === "object") {
    run.batchStats = parsed.batchStats as BatchStats;
  }
  if (Array.isArray(parsed.scannedPortals)) {
    run.scannedPortals = parsed.scannedPortals.map((v) => String(v));
  }
  if (Array.isArray(parsed.matchedJobs)) {
    run.matchedJobs = parsed.matchedJobs as MatchedJobSummary[];
  }
  if (parsed.webhookStats && typeof parsed.webhookStats === "object") {
    run.webhookStats = parsed.webhookStats as WebhookStats;
  }
  if (typeof parsed.breakdownRunId === "string" && parsed.breakdownRunId) {
    (run as JobRun & { breakdownRunId?: string; breakdownCount?: number }).breakdownRunId = parsed.breakdownRunId;
    (run as JobRun & { breakdownRunId?: string; breakdownCount?: number }).breakdownCount = Number(parsed.breakdownCount || 0);
  }
  return run;
}

export async function syncScheduledJobsSnapshotToU3(username: string): Promise<boolean> {
  if (!username) return false;
  try {
    const snapshot = JSON.stringify(read(), null, 2);
    return await uploadScheduledJobsBackupToU3(username, snapshot);
  } catch (err) {
    void recordErrorLog({
      source: "scheduled-jobs",
      username,
      error: err,
      context: { operation: "sync_snapshot_to_u3" },
    });
    return false;
  }
}

export async function listScheduledJobsWithSot(username: string): Promise<Pick<Store, "jobs" | "runs">> {
  const safeUser = String(username || "").trim().toLowerCase();
  const localStore = read();

  // Tier 1: MySQL FIRST (shared across VPS 1 & VPS 2)
  if (safeUser && isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      const [runRows] = await pool.query(
        `SELECT id, job_id, status, roles_found, attempt, duration_ms, stdout_tail, error_message, started_at, finished_at
         FROM co_job_runs
         WHERE username = ?
         ORDER BY started_at DESC
         LIMIT 200`,
        [safeUser],
      );
      const mysqlRuns = Array.isArray(runRows)
        ? (runRows as MysqlJobRunRow[]).map(mapMysqlJobRunRowToJobRun)
        : [];
      const latestRunByJob = new Map<string, JobRun>();
      for (const run of mysqlRuns) {
        const existing = latestRunByJob.get(run.jobId);
        if (!existing || Date.parse(run.at || "") > Date.parse(existing.at || "")) {
          latestRunByJob.set(run.jobId, run);
        }
      }
      const [jobRows] = await pool.query(
        `SELECT id, name, engine, status, every_val, unit, timezone, start_at, next_run_at, last_run_at, payload
         FROM co_scheduled_jobs
         WHERE username = ?
         ORDER BY updated_at DESC`,
        [safeUser],
      );
      const localJobMap = new Map(localStore.jobs.map((j) => [j.id, j]));
      const mysqlJobs: ScheduledJob[] = [];
      if (Array.isArray(jobRows)) {
        for (const r of jobRows as Array<Record<string, unknown>>) {
          const id = String(r.id || "");
          if (!id) continue;
          let payloadObj: Record<string, unknown> = {};
          if (typeof r.payload === "string") {
            try { payloadObj = JSON.parse(r.payload) as Record<string, unknown>; } catch { payloadObj = {}; }
          } else if (r.payload && typeof r.payload === "object") {
            payloadObj = r.payload as Record<string, unknown>;
          }
          const base = localJobMap.get(id);
          const latestRun = latestRunByJob.get(id);
          const dbLastRun = r.last_run_at ? String(r.last_run_at) : undefined;
          const baseLastRun = base?.lastRunAt;
          const candidates = [latestRun?.at, dbLastRun, baseLastRun].filter(
            (v): v is string => typeof v === "string" && v.length > 0,
          );
          candidates.sort((a, b) => Date.parse(b) - Date.parse(a));
          const latestAt = candidates[0];
          const useLatestRun = Boolean(latestRun && (!dbLastRun || Date.parse(latestRun.at || "") >= Date.parse(dbLastRun)));
          const merged = {
            ...(base || {}),
            ...payloadObj,
            id,
            name: String(r.name || base?.name || payloadObj.name || id),
            engine: (r.engine || payloadObj.engine || base?.engine || "full") as ScanEngine,
            status: (r.status || payloadObj.status || base?.status || "active") as JobStatus,
            every: typeof r.every_val === "number" ? r.every_val : Number(payloadObj.every ?? base?.every ?? 1),
            unit: (r.unit || payloadObj.unit || base?.unit || "hours") as ScheduleUnit,
            timezone: String(r.timezone || payloadObj.timezone || base?.timezone || "UTC"),
            startAt: String(r.start_at || payloadObj.startAt || base?.startAt || new Date().toISOString()),
            nextRunAt: r.next_run_at ? String(r.next_run_at) : (payloadObj.nextRunAt as string | undefined) || base?.nextRunAt,
            lastRunAt: latestAt,
            lastError: useLatestRun
              ? (latestRun?.state === "failed" ? (latestRun.message || "Run failed") : undefined)
              : base?.lastError,
            rolesFoundCount: useLatestRun
              ? (typeof latestRun?.rolesFound === "number" ? latestRun.rolesFound : 0)
              : (typeof payloadObj.rolesFoundCount === "number" ? payloadObj.rolesFoundCount : base?.rolesFoundCount),
          } as ScheduledJob;
          mysqlJobs.push(merged);
        }
      }
      const mergedJobs = mysqlJobs.length > 0 ? mysqlJobs : localStore.jobs;
      const mergedRuns = mysqlRuns.length > 0 ? mysqlRuns : localStore.runs;
      return { jobs: mergedJobs, runs: mergedRuns };
    } catch (err) {
      void recordErrorLog({
        source: "scheduled-jobs",
        username: safeUser,
        error: err,
        context: { operation: "read_mysql_first_fallback_u3" },
      });
    }
  }

  // Tier 2: U3 per-user backup fallback
  if (safeUser) {
    const rawU3 = await downloadScheduledJobsBackupFromU3(safeUser);
    if (rawU3 && rawU3.trim()) {
      try {
        const parsed = JSON.parse(rawU3) as Partial<Store>;
        const jobs = Array.isArray(parsed.jobs) ? parsed.jobs : [];
        const runs = Array.isArray(parsed.runs) ? parsed.runs : [];
        if (jobs.length > 0 || runs.length > 0) {
          try {
            const target = storeFile();
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, rawU3, "utf8");
          } catch {
            // non-fatal local hydrate error
          }
          return { jobs, runs };
        }
      } catch {
        // invalid U3 JSON, fall through to local file
      }
    }
  }

  // Tier 3: per-user local file fallback
  return { jobs: localStore.jobs, runs: localStore.runs };
}

export function getScheduledJob(id: string): ScheduledJob | undefined {
  if (!isSafeScheduledId(id)) return undefined;
  return read().jobs.find((job) => job.id === id);
}

export async function createScheduledJob(fields: JobFields): Promise<ScheduledJob> {
  return withScheduledStore(storeFile(), (store: Store) => {
    const now = new Date().toISOString();
    const job: ScheduledJob = {
      ...fields,
      id: randomUUID(),
      status: "active",
      nextRunAt: fields.startAt,
      createdAt: now,
      updatedAt: now,
    };
    store.jobs.push(job);
    return job;
  });
}

export async function patchScheduledJob(id: string, raw: unknown): Promise<ScheduledJob | null> {
  if (!isSafeScheduledId(id)) return null;
  return withScheduledStore(storeFile(), (store: Store) => {
    const current = store.jobs.find((item) => item.id === id && item.status !== "deleted");
    if (!current) return null;
    let input: Record<string, unknown>;
    try { input = assertScheduledJobBody(raw) as Record<string, unknown>; }
    catch (error) { throw new ScheduledJobValidationError(error instanceof Error ? error.message : "Scheduled job body must be an object."); }
    if (input.status !== undefined && input.status !== "active" && input.status !== "paused") {
      throw new ScheduledJobValidationError("Invalid status.");
    }
    const fields = parseScheduledJobInput(input, current);
    const startChanged = fields.startAt !== current.startAt;
    const cadenceChanged = fields.every !== current.every || fields.unit !== current.unit || fields.timezone !== current.timezone
      || String(fields.weekdays ?? "") !== String(current.weekdays ?? "");
    Object.assign(current, fields, input.status ? { status: input.status } : {}, { updatedAt: new Date().toISOString() });
    if (!fields.scanTimeoutMinutes) delete current.scanTimeoutMinutes;
    if (!fields.weekdays) delete current.weekdays;
    if (!fields.customPortals) delete current.customPortals;
    if (!fields.portalSelection) delete current.portalSelection;
    if (fields.usePortalConfig === undefined) delete current.usePortalConfig;
    if (!fields.notifications) delete current.notifications;
    if (startChanged) current.nextRunAt = fields.startAt;
    else if (cadenceChanged) current.nextRunAt = nextScheduledRun(current.startAt, fields.every, fields.unit, Date.now(), fields.timezone, fields.weekdays) || current.nextRunAt;
    return current;
  });
}

export async function deleteScheduledJob(id: string): Promise<ScheduledJob | null> {
  return withScheduledStore(storeFile(), (store: Store) => {
    const job = store.jobs.find((item) => item.id === id && item.status !== "deleted");
    if (!job) return null;
    job.status = "deleted";
    job.updatedAt = new Date().toISOString();
    store.queue = store.queue.filter((item) => item.jobId !== id);
    return job;
  });
}
