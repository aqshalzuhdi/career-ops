import { randomUUID } from "node:crypto";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { enqueueJobToMysql } from "@/lib/mysql-queue";
import { buildOpenApiSpec } from "@/lib/openapi-spec";

export type ApiEndpointParameterOverride = {
  in: "header" | "query";
  name: string;
  required?: boolean;
  type?: string;
  description?: string;
  example?: string;
  hidden?: boolean;
  isCustom?: boolean;
};

export type ApiEndpointSetting = {
  endpointKey: string;
  enabled: boolean;
  allowTokenAccess: boolean;
  showInDocs: boolean;
  deprecated: boolean;
  deprecationMessage: string | null;
  sunsetAt: string | null;
  successorPath: string | null;
  customSummary: string | null;
  customDescription: string | null;
  customRequestBody: Record<string, unknown> | null;
  customResponses: Record<string, unknown> | null;
  customParameters: ApiEndpointParameterOverride[] | null;
  allowSyncMode: boolean;
  syncDisabledMessage: string | null;
  updatedBy: string | null;
  updatedAt: number;
};

export type ApiEndpointSettingInput = {
  enabled?: boolean;
  allowTokenAccess?: boolean;
  showInDocs?: boolean;
  deprecated?: boolean;
  deprecationMessage?: string | null;
  sunsetAt?: string | null;
  successorPath?: string | null;
  customSummary?: string | null;
  customDescription?: string | null;
  customRequestBody?: Record<string, unknown> | null;
  customResponses?: Record<string, unknown> | null;
  customParameters?: ApiEndpointParameterOverride[] | null;
  allowSyncMode?: boolean;
  syncDisabledMessage?: string | null;
};

const CACHE_TTL_MS = 20_000;
let cachedMap: Map<string, ApiEndpointSetting> | null = null;
let cachedAt = 0;

export function invalidateApiRegistryCache(): void {
  cachedMap = null;
  cachedAt = 0;
}

export function normalizeEndpointKey(method: string, routePath: string): string {
  return `${method.trim().toUpperCase()} ${routePath.trim()}`;
}

export function isProtectedCoreEndpoint(routePath: string): boolean {
  const p = routePath.toLowerCase();
  return (
    p.startsWith("/api/auth/") ||
    p.startsWith("/api/admin/") ||
    p === "/api/health" ||
    p === "/api/version" ||
    p === "/api/docs/openapi.json"
  );
}

export function isEndpointSunsetPassed(setting: ApiEndpointSetting | null | undefined): boolean {
  if (!setting?.sunsetAt) return false;
  const ts = Date.parse(setting.sunsetAt);
  return Number.isFinite(ts) && ts <= Date.now();
}

export function buildDeprecationHeaders(setting: ApiEndpointSetting): Record<string, string> {
  const headers: Record<string, string> = {};
  if (setting.deprecated || setting.sunsetAt) {
    headers.Deprecation = "true";
  }
  if (setting.sunsetAt) {
    const d = new Date(setting.sunsetAt);
    if (!Number.isNaN(d.getTime())) {
      headers.Sunset = d.toUTCString();
    }
  }
  if (setting.successorPath) {
    headers.Link = `<${setting.successorPath}>; rel="successor-version"`;
  }
  return headers;
}

function safeParseJsonObject(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
  }
  return null;
}

export function sanitizeParameterOverrides(raw: unknown): ApiEndpointParameterOverride[] | null {
  if (raw === null || raw === undefined || raw === "") return null;
  let arr: unknown = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(arr)) return null;
  const seen = new Set<string>();
  const result: ApiEndpointParameterOverride[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const location = String(obj.in || "").trim().toLowerCase();
    if (location !== "header" && location !== "query") continue;
    const name = String(obj.name || "").trim();
    if (!name) continue;
    const key = `${location}:${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      in: location,
      name,
      required: Boolean(obj.required),
      type: String(obj.type || "string").trim() || "string",
      description: obj.description ? String(obj.description).trim() : "",
      example: obj.example !== undefined && obj.example !== null ? String(obj.example) : "",
      hidden: Boolean(obj.hidden),
      isCustom: obj.isCustom !== undefined ? Boolean(obj.isCustom) : false,
    });
  }
  return result.length > 0 ? result : null;
}

function rowToSetting(row: Record<string, unknown>): ApiEndpointSetting {
  return {
    endpointKey: String(row.endpoint_key || ""),
    enabled: Number(row.enabled ?? 1) !== 0,
    allowTokenAccess: Number(row.allow_token_access ?? 1) !== 0,
    showInDocs: Number(row.show_in_docs ?? 1) !== 0,
    deprecated: Number(row.deprecated ?? 0) !== 0,
    deprecationMessage: row.deprecation_message ? String(row.deprecation_message) : null,
    sunsetAt: row.sunset_at ? String(row.sunset_at) : null,
    successorPath: row.successor_path ? String(row.successor_path) : null,
    customSummary: row.custom_summary ? String(row.custom_summary) : null,
    customDescription: row.custom_description ? String(row.custom_description) : null,
    customRequestBody: safeParseJsonObject(row.custom_request_body),
    customResponses: safeParseJsonObject(row.custom_responses),
    customParameters: sanitizeParameterOverrides(row.custom_parameters),
    allowSyncMode: Number(row.allow_sync_mode ?? 1) !== 0,
    syncDisabledMessage: row.sync_disabled_message ? String(row.sync_disabled_message) : null,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    updatedAt: Number(row.updated_at || 0),
  };
}

const DEFAULT_REGISTRY_SEEDS = [
  {
    endpointKey: "POST /api/v1/application-kit",
    enabled: 1,
    allowTokenAccess: 1,
    showInDocs: 1,
    deprecated: 1,
    deprecationMessage: "Endpoint POST /api/v1/application-kit telah deprecated. Gunakan POST /api/v2/application-kit untuk opsi PDF base64, template, dan gaya bahasa.",
    successorPath: "/api/v2/application-kit",
    allowSyncMode: 1,
    syncDisabledMessage: null,
  },
  {
    endpointKey: "POST /api/v2/application-kit",
    enabled: 1,
    allowTokenAccess: 1,
    showInDocs: 1,
    deprecated: 0,
    deprecationMessage: null,
    successorPath: null,
    allowSyncMode: 0,
    syncDisabledMessage: "Mode sinkronus (async: false) dinonaktifkan oleh administrator karena kapasitas VPS. Gunakan async: true dengan callbackUrl.",
  },
];

let seedsEnsured = false;
async function ensureDefaultApiRegistrySeeds(pool: ReturnType<typeof getMysqlPool>): Promise<void> {
  if (seedsEnsured) return;
  const now = Date.now();
  for (const s of DEFAULT_REGISTRY_SEEDS) {
    try {
      await pool.execute(
        `INSERT IGNORE INTO co_api_endpoint_settings (
          endpoint_key, enabled, allow_token_access, show_in_docs, deprecated,
          deprecation_message, successor_path, allow_sync_mode, sync_disabled_message,
          updated_by, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'system-seed', ?)`,
        [
          s.endpointKey,
          s.enabled,
          s.allowTokenAccess,
          s.showInDocs,
          s.deprecated,
          s.deprecationMessage,
          s.successorPath,
          s.allowSyncMode,
          s.syncDisabledMessage,
          now,
        ],
      );
    } catch {
    }
  }
  seedsEnsured = true;
}

export async function loadAllApiEndpointSettings(forceRefresh = false): Promise<Map<string, ApiEndpointSetting>> {
  if (!isMysqlEnabled()) return new Map();
  if (!forceRefresh && cachedMap && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedMap;
  }
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  await ensureDefaultApiRegistrySeeds(pool);
  const [rows] = await pool.query("SELECT * FROM co_api_endpoint_settings");
  const map = new Map<string, ApiEndpointSetting>();
  if (Array.isArray(rows)) {
    for (const r of rows) {
      const setting = rowToSetting(r as Record<string, unknown>);
      if (setting.endpointKey) map.set(setting.endpointKey, setting);
    }
  }
  cachedMap = map;
  cachedAt = Date.now();
  return map;
}

export async function saveApiEndpointSetting(
  endpointKey: string,
  input: ApiEndpointSettingInput,
  actorUsername: string,
): Promise<ApiEndpointSetting> {
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const existing = (await loadAllApiEndpointSettings(true)).get(endpointKey);
  const now = Date.now();
  const next: ApiEndpointSetting = {
    endpointKey,
    enabled: input.enabled ?? existing?.enabled ?? true,
    allowTokenAccess: input.allowTokenAccess ?? existing?.allowTokenAccess ?? true,
    showInDocs: input.showInDocs ?? existing?.showInDocs ?? true,
    deprecated: input.deprecated ?? existing?.deprecated ?? false,
    deprecationMessage:
      input.deprecationMessage !== undefined ? input.deprecationMessage : (existing?.deprecationMessage ?? null),
    sunsetAt: input.sunsetAt !== undefined ? input.sunsetAt : (existing?.sunsetAt ?? null),
    successorPath: input.successorPath !== undefined ? input.successorPath : (existing?.successorPath ?? null),
    customSummary: input.customSummary !== undefined ? input.customSummary : (existing?.customSummary ?? null),
    customDescription:
      input.customDescription !== undefined ? input.customDescription : (existing?.customDescription ?? null),
    customRequestBody:
      input.customRequestBody !== undefined ? input.customRequestBody : (existing?.customRequestBody ?? null),
    customResponses:
      input.customResponses !== undefined ? input.customResponses : (existing?.customResponses ?? null),
    customParameters:
      input.customParameters !== undefined ? input.customParameters : (existing?.customParameters ?? null),
    allowSyncMode: input.allowSyncMode ?? existing?.allowSyncMode ?? true,
    syncDisabledMessage:
      input.syncDisabledMessage !== undefined ? input.syncDisabledMessage : (existing?.syncDisabledMessage ?? null),
    updatedBy: actorUsername,
    updatedAt: now,
  };

  await pool.execute(
    `INSERT INTO co_api_endpoint_settings (
      endpoint_key, enabled, allow_token_access, show_in_docs, deprecated,
      deprecation_message, sunset_at, successor_path,
      custom_summary, custom_description, custom_request_body, custom_responses, custom_parameters,
      allow_sync_mode, sync_disabled_message, updated_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      enabled = VALUES(enabled),
      allow_token_access = VALUES(allow_token_access),
      show_in_docs = VALUES(show_in_docs),
      deprecated = VALUES(deprecated),
      deprecation_message = VALUES(deprecation_message),
      sunset_at = VALUES(sunset_at),
      successor_path = VALUES(successor_path),
      custom_summary = VALUES(custom_summary),
      custom_description = VALUES(custom_description),
      custom_request_body = VALUES(custom_request_body),
      custom_responses = VALUES(custom_responses),
      custom_parameters = VALUES(custom_parameters),
      allow_sync_mode = VALUES(allow_sync_mode),
      sync_disabled_message = VALUES(sync_disabled_message),
      updated_by = VALUES(updated_by),
      updated_at = VALUES(updated_at)`,
    [
      next.endpointKey,
      next.enabled ? 1 : 0,
      next.allowTokenAccess ? 1 : 0,
      next.showInDocs ? 1 : 0,
      next.deprecated ? 1 : 0,
      next.deprecationMessage,
      next.sunsetAt,
      next.successorPath,
      next.customSummary,
      next.customDescription,
      next.customRequestBody ? JSON.stringify(next.customRequestBody) : null,
      next.customResponses ? JSON.stringify(next.customResponses) : null,
      next.customParameters && next.customParameters.length > 0 ? JSON.stringify(next.customParameters) : null,
      next.allowSyncMode ? 1 : 0,
      next.syncDisabledMessage,
      next.updatedBy,
      next.updatedAt,
    ],
  );
  invalidateApiRegistryCache();
  return next;
}

function pathTemplateToRegex(template: string): RegExp {
  const escaped = template.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{[^}]+\\\}/g, "[^/]+");
  return new RegExp(`^${escaped}$`);
}

export function matchEndpointSetting(
  method: string,
  pathname: string,
  map: Map<string, ApiEndpointSetting>,
): ApiEndpointSetting | null {
  if (map.size === 0) return null;
  const upper = method.toUpperCase();
  const exact = map.get(`${upper} ${pathname}`);
  if (exact) return exact;
  for (const [key, setting] of map.entries()) {
    const sp = key.indexOf(" ");
    if (sp === -1) continue;
    const m = key.slice(0, sp);
    const tpl = key.slice(sp + 1);
    if (m !== upper || !tpl.includes("{")) continue;
    if (pathTemplateToRegex(tpl).test(pathname)) return setting;
  }
  return null;
}

export function computeUnavailableTokenAcls(
  settingsMap: Map<string, ApiEndpointSetting>,
  origin = "",
): Set<string> {
  const unavailable = new Set<string>();
  if (settingsMap.size === 0) return unavailable;
  const spec = buildOpenApiSpec(origin, null) as {
    paths?: Record<string, Record<string, { "x-permission"?: string | null }>>;
  };
  const aclStatus = new Map<string, { total: number; activeForToken: number }>();
  const paths = spec.paths || {};
  for (const [routePath, methods] of Object.entries(paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const perm = typeof op?.["x-permission"] === "string" ? op["x-permission"].trim() : "";
      if (!perm) continue;
      const key = normalizeEndpointKey(method, routePath);
      const setting = settingsMap.get(key);
      const enabled = setting ? setting.enabled && !isEndpointSunsetPassed(setting) : true;
      const allowToken = setting ? setting.allowTokenAccess : true;
      const cur = aclStatus.get(perm) || { total: 0, activeForToken: 0 };
      cur.total += 1;
      if (enabled && allowToken) cur.activeForToken += 1;
      aclStatus.set(perm, cur);
    }
  }
  for (const [perm, info] of aclStatus.entries()) {
    if (info.total > 0 && info.activeForToken === 0) {
      unavailable.add(perm);
    }
  }
  return unavailable;
}

export async function countAffectedTokensForAcls(acls: string[]): Promise<number> {
  if (!isMysqlEnabled() || acls.length === 0) return 0;
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [rows] = await pool.query(
    "SELECT acls_json FROM co_api_tokens WHERE deleted_at IS NULL",
  );
  if (!Array.isArray(rows)) return 0;
  const removeSet = new Set(acls);
  let count = 0;
  for (const r of rows) {
    try {
      const arr = JSON.parse(String((r as Record<string, unknown>).acls_json || "[]"));
      if (Array.isArray(arr) && arr.some((a) => removeSet.has(String(a)))) {
        count += 1;
      }
    } catch {
    }
  }
  return count;
}

export async function enqueueApiAclCleanup(actorUsername: string, acls: string[], reason: string): Promise<string | null> {
  if (!isMysqlEnabled() || acls.length === 0) return null;
  const requestId = randomUUID();
  return enqueueJobToMysql(actorUsername, {
    id: `api_acl_cleanup:${requestId}`,
    jobType: "api_acl_cleanup",
    requestId,
    username: actorUsername,
    removeAcls: acls,
    reason,
  });
}

export function applyRegistryToOpenApiSpec<
  T extends {
    tags?: Array<{ name: string; description?: string }>;
    paths?: Record<string, Record<string, Record<string, unknown>>>;
  },
>(spec: T, settingsMap: Map<string, ApiEndpointSetting>, options?: { includeHidden?: boolean }): T {
  const includeHidden = Boolean(options?.includeHidden);
  const paths = spec.paths || {};
  const nextPaths: Record<string, Record<string, Record<string, unknown>>> = {};
  let hasDeprecated = false;

  for (const [routePath, methods] of Object.entries(paths)) {
    const nextMethods: Record<string, Record<string, unknown>> = {};
    for (const [method, rawOp] of Object.entries(methods)) {
      const key = normalizeEndpointKey(method, routePath);
      const setting = settingsMap.get(key);
      const showInDocs = setting ? setting.showInDocs : true;
      if (!showInDocs && !includeHidden) continue;

      const op: Record<string, unknown> = { ...rawOp };
      const isDeprecated = Boolean(setting ? setting.deprecated : op.deprecated);
      const originalTags = Array.isArray(op.tags) ? (op.tags as string[]) : ["API"];
      const originalTag = originalTags[0] || "API";
      const sunsetPassed = setting ? isEndpointSunsetPassed(setting) : false;

      if (setting?.customSummary) op.summary = setting.customSummary;
      if (setting?.customDescription) op.description = setting.customDescription;
      if (setting?.customRequestBody) {
        op.requestBody = {
          ...(op.requestBody && typeof op.requestBody === "object"
            ? (op.requestBody as Record<string, unknown>)
            : {}),
          content: {
            "application/json": setting.customRequestBody,
          },
        };
      }
      if (setting?.customResponses) {
        const mergedResponses: Record<string, unknown> = {
          ...(op.responses && typeof op.responses === "object"
            ? (op.responses as Record<string, unknown>)
            : {}),
        };
        for (const [code, override] of Object.entries(setting.customResponses)) {
          if (override && typeof override === "object" && !Array.isArray(override)) {
            const ovObj = override as Record<string, unknown>;
            if (ovObj.content || ovObj.description) {
              mergedResponses[code] = ovObj;
            } else {
              mergedResponses[code] = {
                description: `Response ${code}`,
                content: { "application/json": { example: ovObj } },
              };
            }
          }
        }
        op.responses = mergedResponses;
      }
      if (setting?.customParameters && setting.customParameters.length > 0) {
        const baseParams = Array.isArray(op.parameters) ? (op.parameters as Array<Record<string, unknown>>) : [];
        const hiddenKeys = new Set<string>();
        const overrideMap = new Map<string, ApiEndpointParameterOverride>();
        for (const p of setting.customParameters) {
          const pKey = `${p.in}:${p.name.toLowerCase()}`;
          if (p.hidden) {
            hiddenKeys.add(pKey);
          } else {
            overrideMap.set(pKey, p);
          }
        }
        const mergedParams: Array<Record<string, unknown>> = [];
        const seenKeys = new Set<string>();
        for (const bp of baseParams) {
          const bpIn = String(bp.in || "").toLowerCase();
          const bpName = String(bp.name || "");
          const pKey = `${bpIn}:${bpName.toLowerCase()}`;
          if (hiddenKeys.has(pKey)) continue;
          const ov = overrideMap.get(pKey);
          if (ov) {
            mergedParams.push({
              ...bp,
              name: ov.name,
              in: ov.in,
              required: Boolean(ov.required),
              description: ov.description || "",
              schema: {
                ...(bp.schema && typeof bp.schema === "object" ? (bp.schema as Record<string, unknown>) : {}),
                type: ov.type || "string",
                ...(ov.example ? { example: ov.example, default: ov.example } : {}),
              },
            });
            seenKeys.add(pKey);
          } else {
            mergedParams.push(bp);
            seenKeys.add(pKey);
          }
        }
        for (const [pKey, ov] of overrideMap.entries()) {
          if (seenKeys.has(pKey)) continue;
          mergedParams.push({
            name: ov.name,
            in: ov.in,
            required: Boolean(ov.required),
            description: ov.description || "",
            schema: {
              type: ov.type || "string",
              ...(ov.example ? { example: ov.example, default: ov.example } : {}),
            },
          });
        }
        op.parameters = mergedParams;
      }

      if (isDeprecated || sunsetPassed) {
        hasDeprecated = true;
        op.deprecated = true;
        op["x-original-tag"] = originalTag;
        op.tags = ["Deprecated"];
        if (setting?.deprecationMessage) op["x-deprecation-message"] = setting.deprecationMessage;
        if (setting?.sunsetAt) op["x-sunset-at"] = setting.sunsetAt;
        if (setting?.successorPath) op["x-successor-path"] = setting.successorPath;
      }
      if (setting) {
        op["x-endpoint-enabled"] = setting.enabled && !sunsetPassed;
        op["x-allow-token-access"] = setting.allowTokenAccess;
        op["x-show-in-docs"] = setting.showInDocs;
      }
      if (sunsetPassed) {
        op["x-sunset-passed"] = true;
      }

      nextMethods[method] = op;
    }
    if (Object.keys(nextMethods).length > 0) {
      nextPaths[routePath] = nextMethods;
    }
  }

  const baseTags = (spec.tags || []).filter((t) => t.name !== "Deprecated");
  const nextTags = hasDeprecated
    ? [
        {
          name: "Deprecated",
          description: "Endpoint yang segera dihentikan (pinned di posisi paling atas untuk mempercepat migrasi).",
        },
        ...baseTags,
      ]
    : baseTags;

  return {
    ...spec,
    tags: nextTags,
    paths: nextPaths,
  };
}
