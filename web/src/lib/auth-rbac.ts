import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { ensureMysqlSchema, getMysqlPool, isMysqlEnabled } from "@/lib/mysql-db";
import { syncUserTextFilesWithMysql } from "@/lib/user-text-sync";
import { syncUserFilesWithU3 } from "@/lib/u3-storage";

export const ALL_PERMISSIONS = [
  "tab_dashboard",
  "tab_pipeline",
  "tab_intake",
  "tab_agent",
  "tab_scripts",
  "tab_docs",
  "tab_setup",
  "tab_guide",
  "admin_users",
  "admin_users_create",
  "admin_users_detail",
  "admin_users_detail_minimalist",
  "admin_users_detail_full",
  "admin_users_edit",
  "admin_users_role",
  "admin_users_deactivate",
  "admin_users_delete",
  "admin_roles",
  "admin_roles_create",
  "admin_roles_edit",
  "admin_roles_delete",
  "admin_settings",
  "admin_settings_create",
  "admin_settings_edit",
  "admin_settings_delete",
  "admin_traffic",
  "control_panel",
  "fm_view",
  "fm_create",
  "fm_edit",
  "fm_upload",
  "fm_download",
  "fm_download_zip",
  "fm_extract",
  "fm_delete",
  "api_access",
  "api_tokens_manage",
  "api_tokens_create",
  "api_tokens_edit",
  "api_tokens_delete",
  "api_tokens_acl",
  "api_docs",
  "api_tailored_cv",
  "my_traffic_logs",
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

export interface RoleRecord {
  id: string;
  name: string;
  description?: string;
  isSystem?: boolean;
  permissions: string[];
}

export interface UserRecord {
  username: string;
  displayName?: string;
  role: string;
  active?: boolean;
  salt: string;
  passwordHash: string;
  createdAt?: string;
  lastLoginAt?: string | null;
}

export interface AuthenticatedUser {
  username: string;
  displayName: string;
  role: string;
  roleName: string;
  permissions: string[];
  sid: string;
  dataDir: string;
  env: Record<string, string>;
}

export type ProviderFormat = "openai-compatible" | "gemini" | "anthropic" | "openrouter";
export type ProviderStatus = "active" | "draft";

export interface AiProviderEntry {
  id: string;
  name: string;
  baseUrl: string;
  apiFormat: ProviderFormat;
  envKey: string;
  status: ProviderStatus;
  isBuiltIn?: boolean;
  notes?: string;
}

export interface AiModelEntry {
  id: string;
  provider: string;
  model: string;
  type: string;
  active: boolean;
  notes?: string;
}

export interface MasterConfig {
  defaultProvider: string;
  defaultModel: string;
  allowCustomModel: boolean;
  maxAgentSteps: number;
  defaultMaxCvPages?: number;
  allowRegistration: boolean;
  defaultRole: string;
  systemPromptPrefix: string;
  models: Record<string, string[]>;
  aiProviders: AiProviderEntry[];
  aiModels: AiModelEntry[];
  enabledModes: string[];
}

export function isMultiUserEnabled(): boolean {
  return process.env.CAREER_OPS_MULTI_USER !== "0";
}

export function getCodeRoot(): string {
  return resolveCodeRoot(process.cwd(), process.env);
}

function dbPaths() {
  const root = getCodeRoot();
  return {
    root,
    usersRoot: path.join(root, "users"),
    usersDb: path.join(root, ".ui-users.json"),
    rolesDb: path.join(root, ".ui-roles.json"),
    sessionsDb: path.join(root, ".ui-sessions.json"),
    masterCfg: path.join(root, ".ui-master-config.json"),
    trafficLog: path.join(root, ".ui-traffic.log"),
    apiTokensDb: path.join(root, ".ui-api-tokens.json"),
  };
}

export function atomicWriteFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, content, "utf8");
  fs.renameSync(tmp, filePath);
}

export function getAllPermissionsList(rolesDb?: { customPermissions?: string[] }): string[] {
  const custom = Array.isArray(rolesDb?.customPermissions) ? rolesDb.customPermissions : [];
  return [...new Set([...ALL_PERMISSIONS, ...custom])];
}

export function sanitizePermissionsList(perms: unknown, customPermissions: string[] = []): string[] {
  if (!Array.isArray(perms)) return [];
  const allowed = new Set<string>([...ALL_PERMISSIONS, ...customPermissions]);
  return [...new Set(perms.map((p) => String(p || "").trim()).filter((p) => allowed.has(p)))];
}

export function getDefaultRoles(): RoleRecord[] {
  return [
    {
      id: "admin",
      name: "Administrator",
      description: "Akses penuh seluruh kontrol workspace dan administrasi sistem",
      isSystem: true,
      permissions: [...ALL_PERMISSIONS],
    },
    {
      id: "operator",
      name: "Operator",
      description: "Akses penuh seluruh modul workspace kandidat dan panduan",
      isSystem: false,
      permissions: [
        "tab_dashboard",
        "tab_pipeline",
        "tab_intake",
        "tab_agent",
        "tab_scripts",
        "tab_docs",
        "tab_setup",
        "tab_guide",
      ],
    },
    {
      id: "tracker_only",
      name: "Tracker Only",
      description: "Akses Dashboard, Pipeline Tracker, dan Panduan",
      isSystem: false,
      permissions: ["tab_dashboard", "tab_pipeline", "tab_guide"],
    },
    {
      id: "scripts_only",
      name: "Scripts Only",
      description: "Akses Dashboard, Scripts CLI, dan Panduan",
      isSystem: false,
      permissions: ["tab_dashboard", "tab_scripts", "tab_guide"],
    },
  ];
}


const globalForCache = globalThis as typeof globalThis & {
  __coRolesCache?: { data: { roles: RoleRecord[]; customPermissions: string[] }; ts: number };
  __coMasterCache?: { data: MasterConfig; ts: number };
  __coBootstrapped?: Promise<void>;
  __coUserEnvCache?: Map<string, { data: Record<string, string>; ts: number }>;
};
const CACHE_TTL_MS = 5000;

function parseJsonCol<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

export async function loadRolesDb(): Promise<{ roles: RoleRecord[]; customPermissions: string[] }> {
  if (isMysqlEnabled()) {
    const cached = globalForCache.__coRolesCache;
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.data;
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [roleRows] = await pool.query("SELECT id, name, description, is_system, permissions FROM co_roles");
    const [metaRows] = await pool.query("SELECT meta_value FROM co_meta WHERE meta_key = 'custom_permissions'");
    const [permRows] = await pool.query("SELECT id, is_system FROM co_permissions ORDER BY is_system DESC, id ASC");
    const rows = Array.isArray(roleRows) ? (roleRows as Array<Record<string, unknown>>) : [];
    const customRow = Array.isArray(metaRows) ? (metaRows[0] as Record<string, unknown> | undefined) : undefined;
    const metaCustom = parseJsonCol<string[]>(customRow?.meta_value, []);
    const pRows = Array.isArray(permRows) ? (permRows as Array<Record<string, unknown>>) : [];
    if (pRows.length === 0) {
      for (const perm of ALL_PERMISSIONS) {
        await pool.execute("INSERT IGNORE INTO co_permissions (id, description, is_system) VALUES (?, '', 1)", [perm]);
      }
      for (const perm of metaCustom) {
        const clean = String(perm || "").trim();
        if (clean) {
          await pool.execute("INSERT IGNORE INTO co_permissions (id, description, is_system) VALUES (?, '', 0)", [clean]);
        }
      }
    }
    const dbPerms = pRows.map((p) => String(p.id || "").trim()).filter(Boolean);
    const customPermissions = [...new Set([...metaCustom, ...dbPerms.filter((p) => !(ALL_PERMISSIONS as readonly string[]).includes(p))])];
    if (rows.length > 0) {
      const roles: RoleRecord[] = rows.map((r) => ({
        id: String(r.id),
        name: String(r.name),
        description: r.description ? String(r.description) : "",
        isSystem: Boolean(r.is_system),
        permissions: parseJsonCol<string[]>(r.permissions, []),
      }));
      const out = { roles, customPermissions };
      globalForCache.__coRolesCache = { data: out, ts: Date.now() };
      return out;
    }
    const initial = { roles: getDefaultRoles(), customPermissions: [] as string[] };
    await saveRolesDb(initial);
    return initial;
  }

  const { rolesDb } = dbPaths();
  try {
    if (fs.existsSync(rolesDb)) {
      const parsed = JSON.parse(fs.readFileSync(rolesDb, "utf8"));
      if (parsed && Array.isArray(parsed.roles) && parsed.roles.length > 0) {
        return {
          roles: parsed.roles,
          customPermissions: Array.isArray(parsed.customPermissions) ? parsed.customPermissions : [],
        };
      }
    }
  } catch {
  }
  const initial = { roles: getDefaultRoles(), customPermissions: [] as string[] };
  atomicWriteFile(rolesDb, JSON.stringify(initial, null, 2));
  return initial;
}

export async function saveRolesDb(db: { roles: RoleRecord[]; customPermissions?: string[] }): Promise<void> {
  const payload = { roles: db.roles, customPermissions: db.customPermissions || [] };
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query("DELETE FROM co_roles");
      for (const r of payload.roles) {
        await conn.execute(
          "INSERT INTO co_roles (id, name, description, is_system, permissions) VALUES (?, ?, ?, ?, ?)",
          [r.id, r.name, r.description || "", r.isSystem ? 1 : 0, JSON.stringify(r.permissions || [])],
        );
      }
      await conn.execute(
        "INSERT INTO co_meta (meta_key, meta_value) VALUES ('custom_permissions', ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
        [JSON.stringify(payload.customPermissions)],
      );
      for (const perm of payload.customPermissions) {
        const clean = String(perm || "").trim();
        if (clean) {
          await conn.execute("INSERT IGNORE INTO co_permissions (id, description, is_system) VALUES (?, '', 0)", [clean]);
        }
      }
      await conn.commit();
      globalForCache.__coRolesCache = { data: payload, ts: Date.now() };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    return;
  }
  const { rolesDb } = dbPaths();
  atomicWriteFile(rolesDb, JSON.stringify(payload, null, 2));
}

export function buildModelsMap(aiModels: AiModelEntry[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const item of aiModels) {
    if (!item.active) continue;
    const p = item.provider.trim().toLowerCase();
    if (!p || !item.model.trim()) continue;
    if (!out[p]) out[p] = [];
    if (!out[p].includes(item.model.trim())) out[p].push(item.model.trim());
  }
  return out;
}

export function getDefaultAiProviders(): AiProviderEntry[] {
  return [
    {
      id: "gemini",
      name: "Google (Gemini)",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      apiFormat: "gemini",
      envKey: "GEMINI_API_KEY",
      status: "active",
      isBuiltIn: true,
      notes: "Default Gemini API",
    },
    {
      id: "anthropic",
      name: "Anthropic (Claude)",
      baseUrl: "https://api.anthropic.com/v1",
      apiFormat: "anthropic",
      envKey: "ANTHROPIC_API_KEY",
      status: "active",
      isBuiltIn: true,
      notes: "",
    },
    {
      id: "openai",
      name: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
      apiFormat: "openai-compatible",
      envKey: "OPENAI_API_KEY",
      status: "active",
      isBuiltIn: true,
      notes: "",
    },
    {
      id: "openrouter",
      name: "OpenRouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiFormat: "openrouter",
      envKey: "OPENROUTER_API_KEY",
      status: "active",
      isBuiltIn: true,
      notes: "",
    },
  ];
}

export function getDefaultMasterConfig(): MasterConfig {
  const aiProviders = getDefaultAiProviders();
  const aiModels: AiModelEntry[] = [
    { id: "gemini-2-5-flash", provider: "gemini", model: "gemini-2.5-flash", type: "fast", active: true, notes: "Default cepat dan hemat" },
    { id: "gemini-2-5-pro", provider: "gemini", model: "gemini-2.5-pro", type: "reasoning", active: true, notes: "Analisis mendalam" },
    { id: "openrouter-claude-sonnet-4", provider: "openrouter", model: "anthropic/claude-sonnet-4", type: "general", active: true, notes: "" },
    { id: "openai-gpt-4o-mini", provider: "openai", model: "gpt-4o-mini", type: "fast", active: true, notes: "" },
    { id: "anthropic-claude-sonnet-4", provider: "anthropic", model: "claude-sonnet-4-20250514", type: "general", active: true, notes: "" },
  ];
  return {
    defaultProvider: "gemini",
    defaultModel: "gemini-2.5-flash",
    allowCustomModel: true,
    maxAgentSteps: 16,
    defaultMaxCvPages: 2,
    allowRegistration: false,
    defaultRole: "operator",
    systemPromptPrefix: "",
    models: buildModelsMap(aiModels),
    aiProviders,
    aiModels,
    enabledModes: ["oferta", "apply", "scan", "cv", "pipeline", "followup", "deep", "compare"],
  };
}

function normalizeMasterConfig(parsed: Partial<MasterConfig>): MasterConfig {
  const defaults = getDefaultMasterConfig();
  const aiProviders =
    Array.isArray(parsed.aiProviders) && parsed.aiProviders.length > 0
      ? parsed.aiProviders
      : defaults.aiProviders;
  const aiModels =
    Array.isArray(parsed.aiModels) && parsed.aiModels.length > 0
      ? parsed.aiModels
      : defaults.aiModels;
  return {
    ...defaults,
    ...parsed,
    defaultMaxCvPages: typeof parsed.defaultMaxCvPages === "number" && Number.isInteger(parsed.defaultMaxCvPages) && parsed.defaultMaxCvPages >= 1 && parsed.defaultMaxCvPages <= 20 ? parsed.defaultMaxCvPages : defaults.defaultMaxCvPages,
    aiProviders,
    aiModels,
    models: buildModelsMap(aiModels),
    enabledModes: Array.isArray(parsed.enabledModes) ? parsed.enabledModes : defaults.enabledModes,
  };
}

export function getCachedMasterConfig(): MasterConfig {
  if (globalForCache.__coMasterCache) return globalForCache.__coMasterCache.data;
  const { masterCfg } = dbPaths();
  try {
    if (fs.existsSync(masterCfg)) {
      return normalizeMasterConfig(JSON.parse(fs.readFileSync(masterCfg, "utf8")));
    }
  } catch {
  }
  return getDefaultMasterConfig();
}

export async function loadMasterConfig(): Promise<MasterConfig> {
  if (isMysqlEnabled()) {
    const cached = globalForCache.__coMasterCache;
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.data;
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query("SELECT meta_value FROM co_meta WHERE meta_key = 'master_config'");
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    if (row?.meta_value) {
      const cfg = normalizeMasterConfig(parseJsonCol<Partial<MasterConfig>>(row.meta_value, {}));
      globalForCache.__coMasterCache = { data: cfg, ts: Date.now() };
      return cfg;
    }
    const def = getDefaultMasterConfig();
    await saveMasterConfig(def);
    return def;
  }

  const { masterCfg } = dbPaths();
  try {
    if (fs.existsSync(masterCfg)) {
      const cfg = normalizeMasterConfig(JSON.parse(fs.readFileSync(masterCfg, "utf8")));
      globalForCache.__coMasterCache = { data: cfg, ts: Date.now() };
      return cfg;
    }
  } catch {
  }
  const def = getDefaultMasterConfig();
  atomicWriteFile(masterCfg, JSON.stringify(def, null, 2));
  globalForCache.__coMasterCache = { data: def, ts: Date.now() };
  return def;
}

export async function saveMasterConfig(cfg: MasterConfig): Promise<void> {
  const normalized = normalizeMasterConfig(cfg);
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.execute(
      "INSERT INTO co_meta (meta_key, meta_value) VALUES ('master_config', ?) ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)",
      [JSON.stringify(normalized)],
    );
    globalForCache.__coMasterCache = { data: normalized, ts: Date.now() };
    return;
  }
  const { masterCfg } = dbPaths();
  atomicWriteFile(masterCfg, JSON.stringify(normalized, null, 2));
  globalForCache.__coMasterCache = { data: normalized, ts: Date.now() };
}

export async function appendTrafficLog(entry: {
  username?: string;
  ip?: string;
  category?: string;
  method?: string;
  path?: string;
  status?: number;
  detail?: string;
  durationMs?: number;
  userAgent?: string;
  authType?: "session" | "api_token" | "anonymous";
  tokenId?: string;
  tokenName?: string;
}): Promise<void> {
  const record: Record<string, unknown> = {
    ts: new Date().toISOString(),
    username: entry.username || "anonymous",
    ip: entry.ip || "-",
    category: entry.category || "API",
    method: entry.method || "GET",
    path: String(entry.path || "/").slice(0, 300),
    status: entry.status || 200,
    detail: String(entry.detail || "").slice(0, 300),
  };
  if (typeof entry.durationMs === "number" && Number.isFinite(entry.durationMs)) {
    record.durationMs = Math.max(0, Math.round(entry.durationMs));
  }
  if (entry.userAgent) {
    record.userAgent = String(entry.userAgent).slice(0, 160);
  }
  if (entry.authType) {
    record.authType = entry.authType;
  }
  if (entry.tokenId) {
    record.tokenId = entry.tokenId;
  }
  if (entry.tokenName) {
    record.tokenName = entry.tokenName;
  }

  if (isMysqlEnabled()) {
    try {
      await ensureMysqlSchema();
      const pool = getMysqlPool();
      await pool.execute(
        `INSERT INTO co_traffic_logs (ts, username, ip, category, method, path, status, detail, duration_ms, user_agent, auth_type, token_id, token_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          String(record.ts),
          String(record.username),
          String(record.ip),
          String(record.category),
          String(record.method),
          String(record.path),
          Number(record.status),
          String(record.detail),
          typeof record.durationMs === "number" ? record.durationMs : null,
          typeof record.userAgent === "string" ? record.userAgent : null,
          typeof record.authType === "string" ? record.authType : null,
          typeof record.tokenId === "string" ? record.tokenId : null,
          typeof record.tokenName === "string" ? record.tokenName : null,
        ],
      );
    } catch (err) {
      console.error("[traffic-log] MySQL insert failed:", err instanceof Error ? err.message : err);
    }
    return;
  }

  const { trafficLog } = dbPaths();
  try {
    fs.appendFileSync(trafficLog, JSON.stringify(record) + "\n", "utf8");
    const stat = fs.statSync(trafficLog);
    if (stat.size > 5 * 1024 * 1024) {
      const lines = fs.readFileSync(trafficLog, "utf8").trim().split(/\r?\n/);
      atomicWriteFile(trafficLog, lines.slice(-5000).join("\n") + "\n");
    }
  } catch {
  }
}

function mapTrafficRow(r: Record<string, unknown>): Record<string, unknown> {
  return {
    ts: r.ts,
    username: r.username,
    ip: r.ip,
    category: r.category,
    method: r.method,
    path: r.path,
    status: r.status,
    detail: r.detail,
    ...(typeof r.duration_ms === "number" ? { durationMs: r.duration_ms } : {}),
    ...(r.user_agent ? { userAgent: r.user_agent } : {}),
    ...(r.auth_type ? { authType: r.auth_type } : {}),
    ...(r.token_id ? { tokenId: r.token_id } : {}),
    ...(r.token_name ? { tokenName: r.token_name } : {}),
  };
}

export type TrafficLogQuery = {
  page?: number;
  pageSize?: number;
  q?: string;
  category?: string;
  method?: string;
};

export type TrafficLogPage = {
  logs: Array<Record<string, unknown>>;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  categories: string[];
};

export async function readTrafficLogs(input: number | TrafficLogQuery = {}): Promise<TrafficLogPage> {
  const opts: TrafficLogQuery = typeof input === "number" ? { page: 1, pageSize: input } : input;
  const pageSize = Math.max(1, Math.min(200, Math.floor(opts.pageSize || 10)));
  const reqPage = Math.max(1, Math.floor(opts.page || 1));
  const q = String(opts.q || "").trim().toLowerCase();
  const category = String(opts.category || "").trim();
  const method = String(opts.method || "").trim().toUpperCase();

  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const where: string[] = [];
    const params: unknown[] = [];
    if (category && category !== "ALL") {
      where.push("category = ?");
      params.push(category);
    }
    if (method && method !== "ALL") {
      where.push("method = ?");
      params.push(method);
    }
    if (q) {
      const like = `%${q}%`;
      where.push("(LOWER(username) LIKE ? OR LOWER(ip) LIKE ? OR LOWER(path) LIKE ? OR LOWER(detail) LIKE ? OR LOWER(method) LIKE ?)");
      params.push(like, like, like, like, like);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const [countRows] = await pool.query(`SELECT COUNT(*) AS cnt FROM co_traffic_logs ${whereSql}`, params);
    const total = Array.isArray(countRows) && countRows[0] ? Number((countRows[0] as Record<string, unknown>).cnt || 0) : 0;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(reqPage, totalPages);
    const offset = (page - 1) * pageSize;

    const [rows] = await pool.query(
      `SELECT ts, username, ip, category, method, path, status, detail, duration_ms, user_agent, auth_type, token_id, token_name
       FROM co_traffic_logs ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...params, pageSize, offset],
    );
    const [catRows] = await pool.query("SELECT DISTINCT category FROM co_traffic_logs ORDER BY category ASC");
    const categories = Array.isArray(catRows)
      ? (catRows as Array<Record<string, unknown>>).map((r) => String(r.category || "")).filter(Boolean)
      : [];
    return {
      logs: Array.isArray(rows) ? (rows as Array<Record<string, unknown>>).map(mapTrafficRow) : [],
      total,
      page,
      pageSize,
      totalPages,
      categories,
    };
  }

  const { trafficLog } = dbPaths();
  if (!fs.existsSync(trafficLog)) {
    return { logs: [], total: 0, page: 1, pageSize, totalPages: 1, categories: [] };
  }
  const lines = fs.readFileSync(trafficLog, "utf8").trim().split(/\r?\n/).filter(Boolean);
  const allItems: Array<Record<string, unknown>> = [];
  const catSet = new Set<string>();
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const item = JSON.parse(lines[i]) as Record<string, unknown>;
      if (item.category) catSet.add(String(item.category));
      if (category && category !== "ALL" && String(item.category || "") !== category) continue;
      if (method && method !== "ALL" && String(item.method || "").toUpperCase() !== method) continue;
      if (q) {
        const hay = `${item.username || ""} ${item.ip || ""} ${item.path || ""} ${item.detail || ""} ${item.method || ""}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      allItems.push(item);
    } catch {
    }
  }
  const total = allItems.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(reqPage, totalPages);
  const start = (page - 1) * pageSize;
  return {
    logs: allItems.slice(start, start + pageSize),
    total,
    page,
    pageSize,
    totalPages,
    categories: Array.from(catSet).sort(),
  };
}

export async function readUserTrafficLogs(username: string, limit = 500): Promise<Array<Record<string, unknown>>> {
  const target = username.trim().toLowerCase();
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const safeLimit = Math.max(1, Math.min(2000, Math.floor(limit)));
    const [rows] = await pool.query(
      "SELECT ts, username, ip, category, method, path, status, detail, duration_ms, user_agent, auth_type, token_id, token_name FROM co_traffic_logs WHERE LOWER(username) = ? ORDER BY id DESC LIMIT ?",
      [target, safeLimit],
    );
    return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>).map(mapTrafficRow) : [];
  }
  const { trafficLog } = dbPaths();
  if (!fs.existsSync(trafficLog)) return [];
  const lines = fs.readFileSync(trafficLog, "utf8").trim().split(/\r?\n/).filter(Boolean);
  const items: Array<Record<string, unknown>> = [];
  for (let i = lines.length - 1; i >= 0 && items.length < limit; i--) {
    try {
      const parsed = JSON.parse(lines[i]);
      if (String(parsed?.username || "").toLowerCase() === target) {
        items.push(parsed);
      }
    } catch {
    }
  }
  return items;
}

export async function clearTrafficLogs(): Promise<void> {
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.query("TRUNCATE TABLE co_traffic_logs");
    return;
  }
  const { trafficLog } = dbPaths();
  atomicWriteFile(trafficLog, "");
}

export function hashPassword(password: string, salt = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.pbkdf2Sync(String(password), salt, 100000, 32, "sha256").toString("hex");
  return { salt, hash: derived };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!salt || !expectedHash) return false;
  const derived = crypto.pbkdf2Sync(String(password), salt, 100000, 32, "sha256").toString("hex");
  const a = Buffer.from(derived, "hex");
  const b = Buffer.from(expectedHash, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function loadUsersDb(): Promise<{ users: UserRecord[] }> {
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT username, display_name, role, active, salt, password_hash, created_at, last_login_at FROM co_users",
    );
    const list = Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
    return {
      users: list.map((r) => ({
        username: String(r.username),
        displayName: String(r.display_name || r.username),
        role: String(r.role || "operator"),
        active: Boolean(r.active),
        salt: String(r.salt || ""),
        passwordHash: String(r.password_hash || ""),
        createdAt: r.created_at ? String(r.created_at) : undefined,
        lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
      })),
    };
  }
  const { usersDb } = dbPaths();
  try {
    if (fs.existsSync(usersDb)) {
      const parsed = JSON.parse(fs.readFileSync(usersDb, "utf8"));
      if (parsed && Array.isArray(parsed.users)) {
        return parsed;
      }
    }
  } catch {
  }
  return { users: [] };
}

export async function saveUsersDb(db: { users: UserRecord[] }): Promise<void> {
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query("DELETE FROM co_users");
      for (const u of db.users) {
        await conn.execute(
          `INSERT INTO co_users (username, display_name, role, active, salt, password_hash, created_at, last_login_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            u.username,
            u.displayName || u.username,
            u.role || "operator",
            u.active === false ? 0 : 1,
            u.salt || "",
            u.passwordHash || "",
            u.createdAt || null,
            u.lastLoginAt || null,
          ],
        );
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    return;
  }
  const { usersDb } = dbPaths();
  atomicWriteFile(usersDb, JSON.stringify(db, null, 2));
}

export function resolveUserRole(user: { role: string }, rolesDb: { roles: RoleRecord[]; customPermissions?: string[] }) {
  const custom = rolesDb.customPermissions || [];
  const roleObj = rolesDb.roles.find((r) => r.id === user.role);
  if (roleObj) {
    return {
      roleId: roleObj.id,
      roleName: roleObj.name,
      permissions: sanitizePermissionsList(roleObj.permissions, custom),
    };
  }
  const fallback = rolesDb.roles.find((r) => r.id === "operator") || rolesDb.roles[0];
  return {
    roleId: fallback ? fallback.id : "operator",
    roleName: fallback ? fallback.name : "Operator",
    permissions: fallback ? sanitizePermissionsList(fallback.permissions, custom) : [],
  };
}

export function getUserDir(username: string): string {
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "");
  if (!safe) throw new Error("Invalid username");
  return path.join(dbPaths().usersRoot, safe);
}

export function ensureUserWorkspace(username: string): string {
  const dir = getUserDir(username);
  const subdirs = ["config", "data", "reports", "output", "jds", "documents", "writing-samples"];
  for (const sub of subdirs) {
    fs.mkdirSync(path.join(dir, sub), { recursive: true });
  }
  const appsPath = path.join(dir, "data", "applications.md");
  if (!fs.existsSync(appsPath)) {
    fs.writeFileSync(
      appsPath,
      "# Applications Tracker\n\n| # | Date | Company | Role | Score | Status | PDF | Report |\n|---|------|---------|------|-------|--------|-----|--------|\n",
      "utf8",
    );
  }
  const pipePath = path.join(dir, "data", "pipeline.md");
  if (!fs.existsSync(pipePath)) {
    fs.writeFileSync(
      pipePath,
      "# Pipeline Inbox\n\n| URL | Company | Role | Date |\n|-----|---------|------|------|\n",
      "utf8",
    );
  }
  const portalsPath = path.join(dir, "portals.yml");
  if (!fs.existsSync(portalsPath)) {
    fs.writeFileSync(
      portalsPath,
      [
        "title_filter:",
        "  positive: []",
        "  negative: []",
        "",
        "location_filter:",
        "  allow: []",
        "  block: []",
        "  always_allow: []",
        "  block_hard: []",
        "",
        "tracked_companies: []",
        "",
      ].join("\n"),
      "utf8",
    );
  }
  return dir;
}

export function resetUserWorkspace(username: string, opts?: { includeEnv?: boolean }): string {
  const dir = getUserDir(username);
  if (fs.existsSync(dir)) {
    const entries = fs.readdirSync(dir);
    for (const entry of entries) {
      if (!opts?.includeEnv && entry === ".env") continue;
      const full = path.join(dir, entry);
      fs.rmSync(full, { recursive: true, force: true });
    }
  }
  return ensureUserWorkspace(username);
}

function loadUserEnvFile(username: string): Record<string, string> {
  const envPath = path.join(getUserDir(username), ".env");
  const out: Record<string, string> = {};
  if (!fs.existsSync(envPath)) return out;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

function writeUserEnvFile(username: string, envMap: Record<string, string>): void {
  const dir = ensureUserWorkspace(username);
  const envPath = path.join(dir, ".env");
  const lines = Object.entries(envMap).map(([k, v]) => `${k}=${JSON.stringify(v)}`);
  atomicWriteFile(envPath, lines.join("\n") + (lines.length ? "\n" : ""));
}

export function loadUserEnv(username: string): Record<string, string> {
  const cache = globalForCache.__coUserEnvCache;
  const hit = cache?.get(username.toLowerCase());
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return hit.data;
  return loadUserEnvFile(username);
}

export async function loadUserEnvAsync(username: string): Promise<Record<string, string>> {
  const target = username.trim().toLowerCase();
  if (!isMysqlEnabled()) return loadUserEnvFile(target);
  if (!globalForCache.__coUserEnvCache) globalForCache.__coUserEnvCache = new Map();
  const hit = globalForCache.__coUserEnvCache.get(target);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return hit.data;

  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const [rows] = await pool.query("SELECT env_key, env_value FROM co_user_env WHERE username = ?", [target]);
  const list = Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
  if (list.length === 0) {
    const localEnv = loadUserEnvFile(target);
    const entries = Object.entries(localEnv);
    if (entries.length > 0) {
      for (const [k, v] of entries) {
        await pool.execute(
          "INSERT IGNORE INTO co_user_env (username, env_key, env_value) VALUES (?, ?, ?)",
          [target, k, v],
        );
      }
    }
    globalForCache.__coUserEnvCache.set(target, { data: localEnv, ts: Date.now() });
    return localEnv;
  }
  const out: Record<string, string> = {};
  for (const r of list) {
    const k = String(r.env_key || "").trim();
    if (k) out[k] = String(r.env_value ?? "");
  }
  globalForCache.__coUserEnvCache.set(target, { data: out, ts: Date.now() });
  writeUserEnvFile(target, out);
  return out;
}

export function saveUserEnv(username: string, updates: Record<string, string>): void {
  const current = loadUserEnvFile(username);
  for (const [k, v] of Object.entries(updates)) {
    const cleanKey = k.trim();
    if (!/^[A-Z0-9_]+$/.test(cleanKey)) continue;
    if (v === "") {
      delete current[cleanKey];
    } else {
      current[cleanKey] = String(v).replace(/[\r\n]/g, "");
    }
  }
  writeUserEnvFile(username, current);
}

export async function saveUserEnvAsync(username: string, updates: Record<string, string>): Promise<void> {
  const target = username.trim().toLowerCase();
  if (!isMysqlEnabled()) {
    saveUserEnv(target, updates);
    return;
  }
  await ensureMysqlSchema();
  const pool = getMysqlPool();
  const current = { ...(await loadUserEnvAsync(target)) };
  for (const [k, v] of Object.entries(updates)) {
    const cleanKey = k.trim();
    if (!/^[A-Z0-9_]+$/.test(cleanKey)) continue;
    if (v === "") {
      delete current[cleanKey];
      await pool.execute("DELETE FROM co_user_env WHERE username = ? AND env_key = ?", [target, cleanKey]);
    } else {
      const cleanVal = String(v).replace(/[\r\n]/g, "");
      current[cleanKey] = cleanVal;
      await pool.execute(
        "INSERT INTO co_user_env (username, env_key, env_value) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE env_value = VALUES(env_value)",
        [target, cleanKey, cleanVal],
      );
    }
  }
  if (!globalForCache.__coUserEnvCache) globalForCache.__coUserEnvCache = new Map();
  globalForCache.__coUserEnvCache.set(target, { data: current, ts: Date.now() });
  writeUserEnvFile(target, current);
}

export async function bootstrapRolesAndUsers(): Promise<void> {
  if (!globalForCache.__coBootstrapped) {
    globalForCache.__coBootstrapped = (async () => {
      const { usersRoot } = dbPaths();
      fs.mkdirSync(usersRoot, { recursive: true });
      await loadMasterConfig();
      await loadRolesDb();
      const db = await loadUsersDb();
      if (db.users.length === 0) {
        const initialPass = (process.env.CAREER_OPS_UI_PASS || "rahasia123").trim() || "rahasia123";
        const { salt, hash } = hashPassword(initialPass);
        db.users.push({
          username: "admin",
          displayName: "Administrator",
          role: "admin",
          active: true,
          salt,
          passwordHash: hash,
          createdAt: new Date().toISOString(),
          lastLoginAt: null,
        });
        await saveUsersDb(db);
        ensureUserWorkspace("admin");
      }
    })().catch((err) => {
      globalForCache.__coBootstrapped = undefined;
      throw err;
    });
  }
  await globalForCache.__coBootstrapped;
}

export function loadSessions(): Record<string, { username: string; createdAt: number }> {
  const { sessionsDb } = dbPaths();
  try {
    if (fs.existsSync(sessionsDb)) {
      const parsed = JSON.parse(fs.readFileSync(sessionsDb, "utf8"));
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {
  }
  return {};
}

export function saveSessions(sessions: Record<string, { username: string; createdAt: number }>): void {
  const { sessionsDb } = dbPaths();
  atomicWriteFile(sessionsDb, JSON.stringify(sessions, null, 2));
}

export async function createSession(username: string): Promise<string> {
  const sid = crypto.randomBytes(24).toString("hex");
  const now = Date.now();
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.execute("INSERT INTO co_sessions (sid, username, created_at) VALUES (?, ?, ?)", [sid, username, now]);
    return sid;
  }
  const sessions = loadSessions();
  sessions[sid] = { username, createdAt: now };
  saveSessions(sessions);
  return sid;
}

export async function deleteSession(sid: string): Promise<void> {
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.execute("DELETE FROM co_sessions WHERE sid = ?", [sid]);
    return;
  }
  const sessions = loadSessions();
  if (sessions[sid]) {
    delete sessions[sid];
    saveSessions(sessions);
  }
}

export async function authenticateCookie(sid: string | undefined | null): Promise<AuthenticatedUser | null> {
  await bootstrapRolesAndUsers();
  if (!sid) return null;

  let sessionUsername: string | null = null;
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query("SELECT username FROM co_sessions WHERE sid = ? LIMIT 1", [sid]);
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    sessionUsername = row?.username ? String(row.username) : null;
  } else {
    const sessions = loadSessions();
    sessionUsername = sessions[sid]?.username || null;
  }

  if (!sessionUsername) return null;

  const db = await loadUsersDb();
  const user = db.users.find((u) => u.username === sessionUsername);
  if (!user || user.active === false) {
    await deleteSession(sid);
    return null;
  }

  const rolesDb = await loadRolesDb();
  const resolved = resolveUserRole(user, rolesDb);
  const dataDir = ensureUserWorkspace(user.username);
  await syncUserTextFilesWithMysql(user.username);
  await syncUserFilesWithU3(user.username);
  const env = await loadUserEnvAsync(user.username);

  return {
    username: user.username,
    displayName: user.displayName || user.username,
    role: resolved.roleId,
    roleName: resolved.roleName,
    permissions: resolved.permissions,
    sid,
    dataDir,
    env,
  };
}

export interface ApiTokenRecord {
  id: string;
  name: string;
  username: string;
  tokenHash: string;
  prefix: string;
  acls: string[];
  expiresAt: string | null;
  active: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface PublicApiToken {
  id: string;
  name: string;
  username: string;
  prefix: string;
  acls: string[];
  expiresAt: string | null;
  active: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

function hashApiToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function loadApiTokensDbFile(): { tokens: ApiTokenRecord[] } {
  const { apiTokensDb } = dbPaths();
  if (!fs.existsSync(apiTokensDb)) return { tokens: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(apiTokensDb, "utf8"));
    return { tokens: Array.isArray(parsed?.tokens) ? parsed.tokens : [] };
  } catch {
    return { tokens: [] };
  }
}

function saveApiTokensDbFile(db: { tokens: ApiTokenRecord[] }): void {
  const { apiTokensDb } = dbPaths();
  atomicWriteFile(apiTokensDb, JSON.stringify(db, null, 2));
}

function toPublicToken(t: ApiTokenRecord): PublicApiToken {
  return {
    id: t.id,
    name: t.name,
    username: t.username,
    prefix: t.prefix,
    acls: Array.isArray(t.acls) ? t.acls : [],
    expiresAt: t.expiresAt || null,
    active: t.active !== false,
    createdAt: t.createdAt,
    lastUsedAt: t.lastUsedAt || null,
  };
}

function mapTokenRow(r: Record<string, unknown>): ApiTokenRecord {
  return {
    id: String(r.id),
    name: String(r.name),
    username: String(r.username),
    tokenHash: String(r.token_hash),
    prefix: String(r.prefix),
    acls: parseJsonCol<string[]>(r.acls, []),
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    active: Boolean(r.active),
    createdAt: String(r.created_at),
    lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
  };
}

export async function listUserApiTokens(username: string): Promise<PublicApiToken[]> {
  const target = username.trim().toLowerCase();
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT id, name, username, token_hash, prefix, acls, expires_at, active, created_at, last_used_at FROM co_api_tokens WHERE username = ? ORDER BY created_at DESC",
      [target],
    );
    return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>).map((r) => toPublicToken(mapTokenRow(r))) : [];
  }
  const db = loadApiTokensDbFile();
  return db.tokens.filter((t) => t.username === target).map(toPublicToken);
}

export async function createApiToken(input: {
  username: string;
  name: string;
  acls: string[];
  expiresAt: string | null;
}): Promise<{ token: PublicApiToken; rawToken: string }> {
  const rawToken = `cops_tok_${crypto.randomBytes(24).toString("hex")}`;
  const record: ApiTokenRecord = {
    id: crypto.randomUUID(),
    name: input.name.trim() || "API Token",
    username: input.username.trim().toLowerCase(),
    tokenHash: hashApiToken(rawToken),
    prefix: rawToken.slice(0, 16),
    acls: [...new Set(input.acls.map((a) => String(a).trim()).filter(Boolean))],
    expiresAt: input.expiresAt || null,
    active: true,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    await pool.execute(
      `INSERT INTO co_api_tokens (id, name, username, token_hash, prefix, acls, expires_at, active, created_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.name,
        record.username,
        record.tokenHash,
        record.prefix,
        JSON.stringify(record.acls),
        record.expiresAt,
        1,
        record.createdAt,
        null,
      ],
    );
    return { token: toPublicToken(record), rawToken };
  }
  const db = loadApiTokensDbFile();
  db.tokens.unshift(record);
  saveApiTokensDbFile(db);
  return { token: toPublicToken(record), rawToken };
}

export async function updateUserApiToken(
  username: string,
  id: string,
  patch: { name?: string; acls?: string[]; expiresAt?: string | null; active?: boolean },
): Promise<PublicApiToken | null> {
  const targetUser = username.trim().toLowerCase();
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT id, name, username, token_hash, prefix, acls, expires_at, active, created_at, last_used_at FROM co_api_tokens WHERE id = ? AND username = ? LIMIT 1",
      [id, targetUser],
    );
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    if (!row) return null;
    const item = mapTokenRow(row);
    if (typeof patch.name === "string" && patch.name.trim()) item.name = patch.name.trim();
    if (Array.isArray(patch.acls)) item.acls = [...new Set(patch.acls.map((a) => String(a).trim()).filter(Boolean))];
    if (patch.expiresAt !== undefined) item.expiresAt = patch.expiresAt || null;
    if (typeof patch.active === "boolean") item.active = patch.active;
    await pool.execute(
      "UPDATE co_api_tokens SET name = ?, acls = ?, expires_at = ?, active = ? WHERE id = ? AND username = ?",
      [item.name, JSON.stringify(item.acls), item.expiresAt, item.active ? 1 : 0, id, targetUser],
    );
    return toPublicToken(item);
  }
  const db = loadApiTokensDbFile();
  const item = db.tokens.find((t) => t.id === id && t.username === targetUser);
  if (!item) return null;
  if (typeof patch.name === "string" && patch.name.trim()) {
    item.name = patch.name.trim();
  }
  if (Array.isArray(patch.acls)) {
    item.acls = [...new Set(patch.acls.map((a) => String(a).trim()).filter(Boolean))];
  }
  if (patch.expiresAt !== undefined) {
    item.expiresAt = patch.expiresAt || null;
  }
  if (typeof patch.active === "boolean") {
    item.active = patch.active;
  }
  saveApiTokensDbFile(db);
  return toPublicToken(item);
}

export async function regenerateUserApiToken(
  username: string,
  id: string,
): Promise<{ token: PublicApiToken; rawToken: string } | null> {
  const targetUser = username.trim().toLowerCase();
  const rawToken = `cops_tok_${crypto.randomBytes(24).toString("hex")}`;
  const tokenHash = hashApiToken(rawToken);
  const prefix = rawToken.slice(0, 16);

  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT id, name, username, token_hash, prefix, acls, expires_at, active, created_at, last_used_at FROM co_api_tokens WHERE id = ? AND username = ? LIMIT 1",
      [id, targetUser],
    );
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    if (!row) return null;
    const item = mapTokenRow(row);
    item.tokenHash = tokenHash;
    item.prefix = prefix;
    await pool.execute(
      "UPDATE co_api_tokens SET token_hash = ?, prefix = ? WHERE id = ? AND username = ?",
      [tokenHash, prefix, id, targetUser],
    );
    return { token: toPublicToken(item), rawToken };
  }

  const db = loadApiTokensDbFile();
  const item = db.tokens.find((t) => t.id === id && t.username === targetUser);
  if (!item) return null;
  item.tokenHash = tokenHash;
  item.prefix = prefix;
  saveApiTokensDbFile(db);
  return { token: toPublicToken(item), rawToken };
}

export async function deleteUserApiToken(username: string, id: string): Promise<boolean> {
  const targetUser = username.trim().toLowerCase();
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [res] = await pool.execute("DELETE FROM co_api_tokens WHERE id = ? AND username = ?", [id, targetUser]);
    return Number((res as { affectedRows?: number })?.affectedRows || 0) > 0;
  }
  const db = loadApiTokensDbFile();
  const before = db.tokens.length;
  db.tokens = db.tokens.filter((t) => !(t.id === id && t.username === targetUser));
  if (db.tokens.length === before) return false;
  saveApiTokensDbFile(db);
  return true;
}

export async function authenticateApiToken(rawToken: string | undefined | null): Promise<{
  user: AuthenticatedUser;
  token: { id: string; name: string; prefix: string };
} | null> {
  await bootstrapRolesAndUsers();
  const clean = String(rawToken || "").trim();
  if (!clean || !clean.startsWith("cops_tok_")) return null;
  const hash = hashApiToken(clean);

  let tok: ApiTokenRecord | null = null;
  if (isMysqlEnabled()) {
    await ensureMysqlSchema();
    const pool = getMysqlPool();
    const [rows] = await pool.query(
      "SELECT id, name, username, token_hash, prefix, acls, expires_at, active, created_at, last_used_at FROM co_api_tokens WHERE token_hash = ? LIMIT 1",
      [hash],
    );
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    if (row) tok = mapTokenRow(row);
  } else {
    const db = loadApiTokensDbFile();
    tok = db.tokens.find((t) => t.tokenHash === hash) || null;
  }

  if (!tok || tok.active === false) return null;
  if (tok.expiresAt) {
    const exp = Date.parse(tok.expiresAt);
    if (!Number.isFinite(exp) || exp <= Date.now()) return null;
  }

  const usersDb = await loadUsersDb();
  const user = usersDb.users.find((u) => u.username === tok!.username);
  if (!user || user.active === false) return null;

  const rolesDb = await loadRolesDb();
  const resolved = resolveUserRole(user, rolesDb);
  const ownerUser = { role: resolved.roleId, permissions: resolved.permissions };
  const tokenAcls = Array.isArray(tok.acls) ? tok.acls : [];
  const effectivePermissions = tokenAcls.filter((perm) => hasPermission(ownerUser, perm));

  const nowIso = new Date().toISOString();
  if (!tok.lastUsedAt || Date.now() - Date.parse(tok.lastUsedAt) > 15_000) {
    if (isMysqlEnabled()) {
      const pool = getMysqlPool();
      void pool.execute("UPDATE co_api_tokens SET last_used_at = ? WHERE id = ?", [nowIso, tok.id]).catch(() => {});
    } else {
      const db = loadApiTokensDbFile();
      const targetTok = db.tokens.find((t) => t.id === tok!.id);
      if (targetTok) {
        targetTok.lastUsedAt = nowIso;
        saveApiTokensDbFile(db);
      }
    }
  }

  const dataDir = ensureUserWorkspace(user.username);
  await syncUserTextFilesWithMysql(user.username);
  await syncUserFilesWithU3(user.username);
  const env = await loadUserEnvAsync(user.username);

  return {
    user: {
      username: user.username,
      displayName: user.displayName || user.username,
      role: resolved.roleId === "admin" ? "api_token" : resolved.roleId,
      roleName: resolved.roleName,
      permissions: effectivePermissions,
      sid: `token:${tok.id}`,
      dataDir,
      env,
    },
    token: { id: tok.id, name: tok.name, prefix: tok.prefix },
  };
}

export function hasPermission(user: Pick<AuthenticatedUser, "role" | "permissions"> | null | undefined, perm: string): boolean {
  if (!user || !Array.isArray(user.permissions)) return false;
  if (user.role === "admin") return true;
  const perms = user.permissions;
  if (perms.includes(perm)) return true;

  if (perm === "admin_panel") {
    return perms.some((p) => p.startsWith("admin_"));
  }
  if (perm === "admin_traffic") {
    return perms.includes("admin_users_traffic_logs");
  }
  if (perm === "admin_users") {
    return perms.some((p) => p === "admin_users" || (p.startsWith("admin_users_") && p !== "admin_users_traffic_logs"));
  }
  if (perm === "admin_users_detail") {
    return perms.includes("admin_users_detail_minimalist") || perms.includes("admin_users_detail_full") || perms.includes("admin_users");
  }
  if (["admin_users_create", "admin_users_edit", "admin_users_role", "admin_users_deactivate", "admin_users_delete"].includes(perm)) {
    return perms.includes("admin_users");
  }
  if (perm === "admin_roles") {
    return perms.some((p) => p === "admin_roles" || p.startsWith("admin_roles_"));
  }
  if (["admin_roles_create", "admin_roles_edit", "admin_roles_delete"].includes(perm)) {
    return perms.includes("admin_roles");
  }
  if (perm === "admin_settings") {
    return perms.some((p) => p === "admin_settings" || p.startsWith("admin_settings_"));
  }
  if (["admin_settings_create", "admin_settings_edit", "admin_settings_delete"].includes(perm)) {
    return perms.includes("admin_settings");
  }
  if (perm === "control_panel" || perm === "fm_view") {
    return perms.includes("control_panel") || perms.includes("fm_view") || perms.some((p) => p.startsWith("fm_"));
  }
  if (perm === "api_access") {
    return (
      perms.includes("api_access") ||
      perms.includes("api_tokens_manage") ||
      perms.includes("api_tokens_create") ||
      perms.includes("api_tokens_edit") ||
      perms.includes("api_tokens_delete") ||
      perms.includes("api_tokens_acl") ||
      perms.includes("api_tailored_cv")
    );
  }
  if (perm === "api_tokens_manage") {
    return (
      perms.includes("api_tokens_manage") ||
      perms.includes("api_tokens_create") ||
      perms.includes("api_tokens_edit") ||
      perms.includes("api_tokens_delete")
    );
  }
  if (["api_tokens_create", "api_tokens_edit", "api_tokens_delete", "api_tokens_acl"].includes(perm)) {
    return perms.includes("api_tokens_manage");
  }
  if (perm === "my_traffic_logs") {
    return perms.includes("my_traffic_logs") || perms.includes("admin_traffic") || perms.includes("admin_users_traffic_logs");
  }
  if (perm.startsWith("fm_")) {
    return perms.includes("control_panel");
  }
  return false;
}

export function mapRouteToPermission(pathname: string): string | null {
  if (
    pathname === "/login" ||
    pathname.startsWith("/api/auth/") ||
    pathname === "/api/version" ||
    pathname === "/api/health"
  ) {
    return null;
  }
  if (pathname === "/admin/users" || pathname.startsWith("/admin/users/")) return "admin_users";
  if (pathname === "/admin/roles" || pathname.startsWith("/admin/roles/")) return "admin_roles";
  if (pathname === "/admin/settings" || pathname.startsWith("/admin/settings/")) return "admin_settings";
  if (pathname === "/admin/logs" || pathname.startsWith("/admin/logs/")) return "admin_traffic";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "admin_panel";
  if (pathname === "/api-docs" || pathname.startsWith("/api-docs/") || pathname.startsWith("/api/docs")) return "api_docs";
  if (pathname === "/api-tokens" || pathname.startsWith("/api-tokens/") || pathname.startsWith("/api/tokens")) return "api_access";
  if (pathname === "/my-logs" || pathname.startsWith("/my-logs/") || pathname.startsWith("/api/my-logs")) return "my_traffic_logs";
  if (pathname.startsWith("/api/v1/tailored-cv")) return "api_tailored_cv";
  if (pathname.startsWith("/api/admin/roles")) return "admin_roles";
  if (pathname.startsWith("/api/admin/users")) return "admin_users";
  if (pathname.startsWith("/api/admin/settings")) return "admin_settings";
  if (pathname.startsWith("/api/admin/logs")) return "admin_traffic";
  if (pathname.startsWith("/files") || pathname === "/api/fm" || pathname.startsWith("/api/fm/")) return "fm_view";

  if (
    pathname === "/" ||
    pathname.startsWith("/analytics") ||
    pathname.startsWith("/api/stats") ||
    pathname.startsWith("/api/whats-new") ||
    pathname.startsWith("/api/usage")
  ) {
    return "tab_dashboard";
  }
  if (
    pathname.startsWith("/pipeline") ||
    pathname.startsWith("/apply") ||
    pathname.startsWith("/followups") ||
    pathname.startsWith("/jobs") ||
    pathname.startsWith("/api/apply") ||
    pathname.startsWith("/api/followups") ||
    pathname.startsWith("/api/status") ||
    pathname.startsWith("/api/tracker") ||
    pathname.startsWith("/api/answers") ||
    pathname.startsWith("/api/application-kit") ||
    pathname.startsWith("/api/company-history") ||
    pathname.startsWith("/api/patterns") ||
    pathname.startsWith("/api/role-change-radar") ||
    pathname.startsWith("/api/quiet-companies") ||
    pathname.startsWith("/api/report") ||
    pathname.startsWith("/api/pipeline")
  ) {
    return "tab_pipeline";
  }
  if (
    pathname.startsWith("/explore") ||
    pathname.startsWith("/portals") ||
    pathname.startsWith("/scheduled-scans") ||
    pathname.startsWith("/workspace") ||
    pathname.startsWith("/api/explore") ||
    pathname.startsWith("/api/portals") ||
    pathname.startsWith("/api/scheduled-jobs") ||
    pathname.startsWith("/api/scheduler") ||
    pathname.startsWith("/api/inbox") ||
    pathname.startsWith("/api/jd")
  ) {
    return "tab_intake";
  }
  if (
    pathname.startsWith("/api/assistant") ||
    pathname.startsWith("/api/run") ||
    pathname.startsWith("/api/runs")
  ) {
    return "tab_agent";
  }
  if (
    pathname.startsWith("/api/doctor") ||
    pathname.startsWith("/api/clis") ||
    pathname.startsWith("/api/keyword-match")
  ) {
    return "tab_scripts";
  }
  if (
    pathname.startsWith("/cv") ||
    pathname.startsWith("/documents") ||
    pathname.startsWith("/output") ||
    pathname.startsWith("/templates") ||
    pathname.startsWith("/api/cv") ||
    pathname.startsWith("/api/cover-pdf") ||
    pathname.startsWith("/api/documents") ||
    pathname.startsWith("/api/output") ||
    pathname.startsWith("/api/prep-progress") ||
    pathname.startsWith("/api/pdf-ready") ||
    pathname.startsWith("/api/templates") ||
    pathname.startsWith("/api/logo") ||
    pathname.startsWith("/api/page-format") ||
    pathname.startsWith("/api/upskill")
  ) {
    return "tab_docs";
  }
  if (
    pathname.startsWith("/config") ||
    pathname.startsWith("/ai-settings") ||
    pathname.startsWith("/personalization") ||
    pathname.startsWith("/api/ai-usage") ||
    pathname.startsWith("/api/profile") ||
    pathname.startsWith("/api/appearance") ||
    pathname.startsWith("/api/memory") ||
    pathname.startsWith("/api/personalization") ||
    pathname.startsWith("/api/linkedin-import") ||
    pathname.startsWith("/api/workspace/") ||
    pathname.startsWith("/api/setup") || pathname.startsWith("/api/models") || pathname.startsWith("/api/providers")
  ) {
    return "tab_setup";
  }
  return "tab_dashboard";
}
