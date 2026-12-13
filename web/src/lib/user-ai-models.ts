import fs from "node:fs";
import path from "node:path";
import { atomicWriteFile, getCodeRoot } from "@/lib/auth-rbac";

export type UserCustomModel = {
  id: string;
  provider: string;
  model: string;
  label?: string;
};

function userModelsPath(username: string): string {
  const safe = username.replace(/[^a-z0-9._-]/gi, "_").toLowerCase();
  return path.join(getCodeRoot(), "users", safe, "ai-models.json");
}

function makeModelId(provider: string, model: string): string {
  return `user-${provider}-${model}`.replace(/[^a-z0-9_-]/gi, "-").toLowerCase();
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
