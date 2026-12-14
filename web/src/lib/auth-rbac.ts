import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";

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

export function loadRolesDb(): { roles: RoleRecord[]; customPermissions: string[] } {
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

export function saveRolesDb(db: { roles: RoleRecord[]; customPermissions?: string[] }): void {
  const { rolesDb } = dbPaths();
  atomicWriteFile(rolesDb, JSON.stringify({ roles: db.roles, customPermissions: db.customPermissions || [] }, null, 2));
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
    allowRegistration: false,
    defaultRole: "operator",
    systemPromptPrefix: "",
    models: buildModelsMap(aiModels),
    aiProviders,
    aiModels,
    enabledModes: ["oferta", "apply", "scan", "cv", "pipeline", "followup", "deep", "compare"],
  };
}

export function loadMasterConfig(): MasterConfig {
  const { masterCfg } = dbPaths();
  const def = getDefaultMasterConfig();
  try {
    if (fs.existsSync(masterCfg)) {
      const parsed = JSON.parse(fs.readFileSync(masterCfg, "utf8"));
      if (parsed && typeof parsed === "object") {
        let aiModels: AiModelEntry[] = Array.isArray(parsed.aiModels) ? parsed.aiModels : [];
        if (aiModels.length === 0 && parsed.models && typeof parsed.models === "object") {
          for (const [prov, list] of Object.entries(parsed.models as Record<string, unknown>)) {
            if (!Array.isArray(list)) continue;
            for (const m of list) {
              const modelName = String(m || "").trim();
              if (!modelName) continue;
              aiModels.push({
                id: (prov + "-" + modelName).replace(/[^a-z0-9_-]/gi, "-").toLowerCase(),
                provider: prov,
                model: modelName,
                type: "general",
                active: true,
                notes: "",
              });
            }
          }
        }
        if (aiModels.length === 0) aiModels = def.aiModels;
        const aiProviders: AiProviderEntry[] =
          Array.isArray(parsed.aiProviders) && parsed.aiProviders.length > 0
            ? parsed.aiProviders
            : def.aiProviders;
        return {
          ...def,
          ...parsed,
          aiProviders,
          aiModels,
          models: buildModelsMap(aiModels),
          enabledModes: Array.isArray(parsed.enabledModes) ? parsed.enabledModes : def.enabledModes,
          defaultRole: typeof parsed.defaultRole === "string" && parsed.defaultRole ? parsed.defaultRole : def.defaultRole,
        };
      }
    }
  } catch {
  }
  atomicWriteFile(masterCfg, JSON.stringify(def, null, 2));
  return def;
}

export function saveMasterConfig(cfg: MasterConfig): void {
  const { masterCfg } = dbPaths();
  atomicWriteFile(masterCfg, JSON.stringify(cfg, null, 2));
}

export function appendTrafficLog(entry: {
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
}): void {
  const { trafficLog } = dbPaths();
  try {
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
    fs.appendFileSync(trafficLog, JSON.stringify(record) + "\n", "utf8");
    const stat = fs.statSync(trafficLog);
    if (stat.size > 5 * 1024 * 1024) {
      const lines = fs.readFileSync(trafficLog, "utf8").trim().split(/\r?\n/);
      atomicWriteFile(trafficLog, lines.slice(-5000).join("\n") + "\n");
    }
  } catch {
  }
}

export function readTrafficLogs(limit = 500): Array<Record<string, unknown>> {
  const { trafficLog } = dbPaths();
  if (!fs.existsSync(trafficLog)) return [];
  const lines = fs.readFileSync(trafficLog, "utf8").trim().split(/\r?\n/).filter(Boolean);
  const items: Array<Record<string, unknown>> = [];
  for (let i = lines.length - 1; i >= 0 && items.length < limit; i--) {
    try {
      items.push(JSON.parse(lines[i]));
    } catch {
    }
  }
  return items;
}

export function readUserTrafficLogs(username: string, limit = 500): Array<Record<string, unknown>> {
  const { trafficLog } = dbPaths();
  if (!fs.existsSync(trafficLog)) return [];
  const target = username.trim().toLowerCase();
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

export function clearTrafficLogs(): void {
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

export function loadUsersDb(): { users: UserRecord[] } {
  const { usersDb } = dbPaths();
  try {
    if (fs.existsSync(usersDb)) {
      const parsed = JSON.parse(fs.readFileSync(usersDb, "utf8"));
      if (parsed && Array.isArray(parsed.users)) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return { users: [] };
}

export function saveUsersDb(db: { users: UserRecord[] }): void {
  const { usersDb } = dbPaths();
  atomicWriteFile(usersDb, JSON.stringify(db, null, 2));
}

export function resolveUserRole(user: { role: string }, rolesDb: { roles: RoleRecord[] }) {
  const roleObj = rolesDb.roles.find((r) => r.id === user.role);
  if (roleObj) {
    return {
      roleId: roleObj.id,
      roleName: roleObj.name,
      permissions: sanitizePermissionsList(roleObj.permissions),
    };
  }
  const fallback = rolesDb.roles.find((r) => r.id === "operator") || rolesDb.roles[0];
  return {
    roleId: fallback ? fallback.id : "operator",
    roleName: fallback ? fallback.name : "Operator",
    permissions: fallback ? sanitizePermissionsList(fallback.permissions) : [],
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

export function loadUserEnv(username: string): Record<string, string> {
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

export function saveUserEnv(username: string, updates: Record<string, string>): void {
  const dir = ensureUserWorkspace(username);
  const envPath = path.join(dir, ".env");
  const current = loadUserEnv(username);
  for (const [k, v] of Object.entries(updates)) {
    const cleanKey = k.trim();
    if (!/^[A-Z0-9_]+$/.test(cleanKey)) continue;
    if (v === "") {
      delete current[cleanKey];
    } else {
      current[cleanKey] = String(v).replace(/[\r\n]/g, "");
    }
  }
  const lines = Object.entries(current).map(([k, v]) => `${k}=${JSON.stringify(v)}`);
  atomicWriteFile(envPath, lines.join("\n") + (lines.length ? "\n" : ""));
}

export function bootstrapRolesAndUsers(): void {
  const { usersRoot } = dbPaths();
  fs.mkdirSync(usersRoot, { recursive: true });
  loadMasterConfig();
  loadRolesDb();
  const db = loadUsersDb();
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
    saveUsersDb(db);
    ensureUserWorkspace("admin");
  }
}

export function loadSessions(): Record<string, { username: string; createdAt: number }> {
  const { sessionsDb } = dbPaths();
  try {
    if (fs.existsSync(sessionsDb)) {
      const parsed = JSON.parse(fs.readFileSync(sessionsDb, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return {};
}

export function saveSessions(sessions: Record<string, { username: string; createdAt: number }>): void {
  const { sessionsDb } = dbPaths();
  atomicWriteFile(sessionsDb, JSON.stringify(sessions, null, 2));
}

export function createSession(username: string): string {
  const sessions = loadSessions();
  const sid = crypto.randomBytes(24).toString("hex");
  sessions[sid] = { username, createdAt: Date.now() };
  saveSessions(sessions);
  return sid;
}

export function deleteSession(sid: string): void {
  if (!sid) return;
  const sessions = loadSessions();
  if (sessions[sid]) {
    delete sessions[sid];
    saveSessions(sessions);
  }
}

export function authenticateCookie(sid: string | undefined | null): AuthenticatedUser | null {
  bootstrapRolesAndUsers();
  if (!sid) return null;
  const sessions = loadSessions();
  const session = sessions[sid];
  if (!session || !session.username) return null;

  const db = loadUsersDb();
  const user = db.users.find((u) => u.username === session.username);
  if (!user || user.active === false) {
    deleteSession(sid);
    return null;
  }

  const rolesDb = loadRolesDb();
  const resolved = resolveUserRole(user, rolesDb);
  const dataDir = ensureUserWorkspace(user.username);
  const env = loadUserEnv(user.username);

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

function loadApiTokensDb(): { tokens: ApiTokenRecord[] } {
  const { apiTokensDb } = dbPaths();
  if (!fs.existsSync(apiTokensDb)) return { tokens: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(apiTokensDb, "utf8"));
    return { tokens: Array.isArray(parsed?.tokens) ? parsed.tokens : [] };
  } catch {
    return { tokens: [] };
  }
}

function saveApiTokensDb(db: { tokens: ApiTokenRecord[] }): void {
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

export function listUserApiTokens(username: string): PublicApiToken[] {
  const target = username.trim().toLowerCase();
  const db = loadApiTokensDb();
  return db.tokens.filter((t) => t.username === target).map(toPublicToken);
}

export function createApiToken(input: {
  username: string;
  name: string;
  acls: string[];
  expiresAt: string | null;
}): { token: PublicApiToken; rawToken: string } {
  const db = loadApiTokensDb();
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
  db.tokens.unshift(record);
  saveApiTokensDb(db);
  return { token: toPublicToken(record), rawToken };
}

export function updateUserApiToken(
  username: string,
  id: string,
  patch: { name?: string; acls?: string[]; expiresAt?: string | null; active?: boolean },
): PublicApiToken | null {
  const targetUser = username.trim().toLowerCase();
  const db = loadApiTokensDb();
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
  saveApiTokensDb(db);
  return toPublicToken(item);
}

export function deleteUserApiToken(username: string, id: string): boolean {
  const targetUser = username.trim().toLowerCase();
  const db = loadApiTokensDb();
  const before = db.tokens.length;
  db.tokens = db.tokens.filter((t) => !(t.id === id && t.username === targetUser));
  if (db.tokens.length === before) return false;
  saveApiTokensDb(db);
  return true;
}

export function authenticateApiToken(rawToken: string | undefined | null): {
  user: AuthenticatedUser;
  token: { id: string; name: string; prefix: string };
} | null {
  bootstrapRolesAndUsers();
  const clean = String(rawToken || "").trim();
  if (!clean || !clean.startsWith("cops_tok_")) return null;
  const db = loadApiTokensDb();
  const hash = hashApiToken(clean);
  const tok = db.tokens.find((t) => t.tokenHash === hash);
  if (!tok || tok.active === false) return null;
  if (tok.expiresAt) {
    const exp = Date.parse(tok.expiresAt);
    if (!Number.isFinite(exp) || exp <= Date.now()) return null;
  }

  const usersDb = loadUsersDb();
  const user = usersDb.users.find((u) => u.username === tok.username);
  if (!user || user.active === false) return null;

  const rolesDb = loadRolesDb();
  const resolved = resolveUserRole(user, rolesDb);
  const ownerUser = { role: resolved.roleId, permissions: resolved.permissions };
  const tokenAcls = Array.isArray(tok.acls) ? tok.acls : [];
  const effectivePermissions = tokenAcls.filter((perm) => hasPermission(ownerUser, perm));

  const nowIso = new Date().toISOString();
  if (!tok.lastUsedAt || Date.now() - Date.parse(tok.lastUsedAt) > 15_000) {
    tok.lastUsedAt = nowIso;
    saveApiTokensDb(db);
  }

  const dataDir = ensureUserWorkspace(user.username);
  const env = loadUserEnv(user.username);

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
    return perms.includes("api_access") || perms.includes("api_tokens_manage") || perms.includes("api_tailored_cv");
  }
  if (perm === "api_tokens_manage") {
    return perms.includes("api_tokens_manage") || perms.includes("api_access");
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
    pathname === "/api/version"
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
    pathname.startsWith("/api/setup") || pathname.startsWith("/api/models") || pathname.startsWith("/api/providers")
  ) {
    return "tab_setup";
  }
  return "tab_dashboard";
}
