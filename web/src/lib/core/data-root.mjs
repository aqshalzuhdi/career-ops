

import path from "node:path";

export function resolveDataRoot(coreRoot, readMarker, env, resolve, join, host) {

  const envName = env.CAREER_OPS_ROOT?.trim() ? "CAREER_OPS_ROOT" : "CAREER_OPS_DATA_DIR";
  const fromEnv = env.CAREER_OPS_ROOT?.trim() || env.CAREER_OPS_DATA_DIR?.trim();
  if (fromEnv) return explicitRoot(resolve(coreRoot, fromEnv), envName, env, host);

  const marker = readMarker(join(coreRoot, ".career-ops-data"));
  if (marker) {
    const content = marker.trim();

    if (content) return explicitRoot(resolve(coreRoot, content), "The .career-ops-data marker", env, host);
  }

  if (isPluginInstallCopy(coreRoot, env, host)) return pluginDefaultDataRoot(host);

  return coreRoot;
}

const PLUGIN_COPY_SUBDIRS = ["cache", "marketplaces", "synced"];

export function claudePluginsRoots(env, host) {
  const roots = [];
  const cacheDir = env.CLAUDE_CODE_PLUGIN_CACHE_DIR?.trim();
  if (cacheDir) roots.push(path.resolve(cacheDir));
  const configDir = env.CLAUDE_CONFIG_DIR?.trim();
  roots.push(path.join(configDir ? path.resolve(configDir) : path.join(host.homedir(), ".claude"), "plugins"));
  return roots;
}

function realSpelling(p, host) {
  try {
    return host.realpath(p);
  } catch {

  }
  const missing = [];
  let current = path.resolve(p);
  for (;;) {
    const parent = path.dirname(current);
    if (parent === current) return null;
    missing.unshift(path.basename(current));
    current = parent;
    try {
      return path.join(host.realpath(current), ...missing);
    } catch {

    }
  }
}

function spellings(p, host) {
  const out = [path.resolve(p)];
  const real = realSpelling(p, host);
  if (real) out.push(real);
  return host.platform === "win32" ? out.map((s) => s.toLowerCase()) : out;
}

function isWithin(child, parent) {
  const rel = path.relative(parent, child);

  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

export function isPluginInstallCopy(dir, env, host) {
  const candidates = spellings(dir, host);
  return claudePluginsRoots(env, host).some((root) => PLUGIN_COPY_SUBDIRS.some((sub) => {
    const parents = spellings(path.join(root, sub), host);
    return candidates.some((c) => parents.some((p) => isWithin(c, p)));
  }));
}

export function pluginDefaultDataRoot(host) {
  return path.join(host.homedir(), "career-ops-data");
}

export class UnsafeDataRootError extends Error {
  
  constructor(root, source, host) {
    super(
      `${source} points inside a Claude Code plugin install (${root}), which Claude Code replaces on every plugin update. ` +
      `Set it to a folder outside ~/.claude/plugins, or remove it to use ${pluginDefaultDataRoot(host)}.`,
    );
    this.name = "UnsafeDataRootError";
    this.code = "CAREER_OPS_UNSAFE_DATA_ROOT";
    this.root = root;
    this.source = source;
  }
}

function explicitRoot(root, source, env, host) {
  if (isPluginInstallCopy(root, env, host)) throw new UnsafeDataRootError(root, source, host);
  return root;
}

export function unsafeDataRootMessage(err) {
  return err instanceof Error &&  (err).code === "CAREER_OPS_UNSAFE_DATA_ROOT" ? err.message : null;
}

export function dataFolderMissingMessage(root) {
  return `Career-Ops data folder not found at ${root}. Set CAREER_OPS_ROOT or CAREER_OPS_DATA_DIR, or run node onboard-write.mjs`;
}
