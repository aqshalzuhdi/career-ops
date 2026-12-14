import fs from "node:fs";
import path from "node:path";
import {
  atomicWriteFile,
  getCodeRoot,
  getCachedMasterConfig,
  type AiProviderEntry,
  type ProviderFormat,
  type ProviderStatus,
} from "@/lib/auth-rbac";

export type UserCustomModel = {
  id: string;
  provider: string;
  model: string;
  label?: string;
};

function userDir(username: string): string {
  const safe = username.replace(/[^a-z0-9._-]/gi, "_").toLowerCase();
  return path.join(getCodeRoot(), "users", safe);
}

function userModelsPath(username: string): string {
  return path.join(userDir(username), "ai-models.json");
}

function userProvidersPath(username: string): string {
  return path.join(userDir(username), "ai-providers.json");
}

function makeModelId(provider: string, model: string): string {
  return `user-${provider}-${model}`.replace(/[^a-z0-9_-]/gi, "-").toLowerCase();
}

export function normalizeProviderEntry(raw: Record<string, unknown>): AiProviderEntry | null {
  const rawId = String(raw.id || raw.name || "").trim().toLowerCase();
  const id = rawId.replace(/[^a-z0-9_-]/gi, "-").replace(/^-+|-+$/g, "");
  const name = String(raw.name || id).trim();
  const baseUrl = String(raw.baseUrl || "").trim().replace(/\/+$/, "");
  if (!id || !name || !baseUrl) return null;
  const fmtRaw = String(raw.apiFormat || "openai-compatible").trim().toLowerCase();
  const apiFormat: ProviderFormat =
    fmtRaw === "gemini" || fmtRaw === "anthropic" || fmtRaw === "openrouter"
      ? fmtRaw
      : "openai-compatible";
  const status: ProviderStatus = String(raw.status || "active").toLowerCase() === "draft" ? "draft" : "active";
  const rawSecretCheck = String(raw.envKey || "").trim();
  const looksLikeSecret = /^(sk-|sk_|aiza|gsk_|xai-|or-|pk_)/i.test(rawSecretCheck) || rawSecretCheck.length > 40;
  const envKeyRaw = looksLikeSecret ? "" : rawSecretCheck.toUpperCase().replace(/[^A-Z0-9_]/g, "_");
  const envKey = envKeyRaw || `AI_KEY_${id.replace(/[^a-z0-9]/gi, "_").toUpperCase()}`;
  return {
    id,
    name,
    baseUrl,
    apiFormat,
    envKey,
    status,
    isBuiltIn: Boolean(raw.isBuiltIn),
    notes: String(raw.notes || "").trim(),
  };
}

export function loadUserCustomModels(username: string): UserCustomModel[] {
  if (!username) return [];
  const filePath = userModelsPath(username);
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is UserCustomModel =>
          Boolean(m && typeof m.provider === "string" && typeof m.model === "string" && m.provider.trim() && m.model.trim()),
      )
      .map((m) => ({
        id: typeof m.id === "string" && m.id ? m.id : makeModelId(m.provider, m.model),
        provider: m.provider.trim().toLowerCase(),
        model: m.model.trim(),
        label: typeof m.label === "string" && m.label.trim() ? m.label.trim() : undefined,
      }));
  } catch {
    return [];
  }
}

export function saveUserCustomModels(username: string, list: UserCustomModel[]): void {
  if (!username) return;
  atomicWriteFile(userModelsPath(username), JSON.stringify(list, null, 2));
}

export function addUserCustomModel(
  username: string,
  entry: { provider: string; model: string; label?: string },
): UserCustomModel[] {
  const provider = entry.provider.trim().toLowerCase();
  const model = entry.model.trim();
  const label = entry.label?.trim() || undefined;
  if (!provider || !model) return loadUserCustomModels(username);

  const current = loadUserCustomModels(username);
  const id = makeModelId(provider, model);
  const filtered = current.filter(
    (m) => !(m.provider === provider && m.model.toLowerCase() === model.toLowerCase()),
  );
  const next = [{ id, provider, model, label }, ...filtered];
  saveUserCustomModels(username, next);
  return next;
}

export function removeUserCustomModel(username: string, idOrPair: string): UserCustomModel[] {
  const current = loadUserCustomModels(username);
  const next = current.filter(
    (m) => m.id !== idOrPair && `${m.provider}::${m.model}` !== idOrPair,
  );
  saveUserCustomModels(username, next);
  return next;
}

export function loadUserCustomProviders(username: string): AiProviderEntry[] {
  if (!username) return [];
  const filePath = userProvidersPath(username);
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeProviderEntry((item || {}) as Record<string, unknown>))
      .filter((x): x is AiProviderEntry => x !== null);
  } catch {
    return [];
  }
}

export function saveUserCustomProviders(username: string, list: AiProviderEntry[]): void {
  if (!username) return;
  atomicWriteFile(userProvidersPath(username), JSON.stringify(list, null, 2));
}

export function upsertUserCustomProvider(username: string, entry: AiProviderEntry): AiProviderEntry[] {
  const current = loadUserCustomProviders(username);
  const idx = current.findIndex((p) => p.id === entry.id);
  const next = idx >= 0
    ? current.map((p, i) => (i === idx ? { ...p, ...entry } : p))
    : [...current, entry];
  saveUserCustomProviders(username, next);
  return next;
}

export function removeUserCustomProvider(username: string, id: string): AiProviderEntry[] {
  const current = loadUserCustomProviders(username);
  const next = current.filter((p) => p.id !== id);
  saveUserCustomProviders(username, next);
  return next;
}

export function resolveEffectiveProviders(username?: string): AiProviderEntry[] {
  const cfg = getCachedMasterConfig();
  const adminActive = (cfg.aiProviders || []).filter((p) => p.status === "active");
  if (!username) return adminActive;
  const personal = loadUserCustomProviders(username);
  const byId = new Map<string, AiProviderEntry>();
  for (const p of adminActive) byId.set(p.id, p);
  for (const p of personal) byId.set(p.id, p);
  return Array.from(byId.values());
}
