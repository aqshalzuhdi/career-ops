import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const APPLY_URL_REQUIRED_MESSAGE = "A valid application URL (https://…) is required";
export const APPLY_URL_BLOCKED_MESSAGE = "This application URL is not allowed";

export class UnsafeApplyUrlError extends Error {
  
  status = 400;
  constructor() {
    super(APPLY_URL_BLOCKED_MESSAGE);
    this.name = "UnsafeApplyUrlError";
  }
}

export function isUnsafeApplyUrlError(err) {
  return err instanceof UnsafeApplyUrlError || (err instanceof Error && err.name === "UnsafeApplyUrlError");
}

export function isBlockedNavigation(err) {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /blockedbyclient|ERR_BLOCKED_BY_CLIENT/i.test(msg);
}

let coreGuard = null;

function coreGuardHref() {
  const script = "liveness-browser";
  const candidates = [];
  try {
    candidates.push(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", ".."));
  } catch {
    
  }
  let cwd = process.cwd();
  for (let i = 0; i < 5; i++) {
    candidates.push(cwd);
    const parent = join(cwd, "..");
    if (parent === cwd) break;
    cwd = parent;
  }
  for (const root of candidates) {
    const file = join(/* turbopackIgnore: true */ root, `${script}.mjs`);
    if (existsSync(/* turbopackIgnore: true */ file)) return pathToFileURL(file).href;
  }
  throw new Error("could not load URL guard");
}

function loadCoreGuard() {
  if (!coreGuard) {

    coreGuard = import(/* webpackIgnore: true */ /* turbopackIgnore: true */ coreGuardHref());
  }
  return coreGuard;
}

export async function blockedApplyUrlResponse(url) {
  const trimmed = (url ?? "").trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return { status: 400, error: APPLY_URL_REQUIRED_MESSAGE };
  }
  const { rejectPrivateOrInvalid } = await loadCoreGuard();
  if (rejectPrivateOrInvalid(trimmed)) {
    return { status: 400, error: APPLY_URL_BLOCKED_MESSAGE };
  }
  return null;
}

export async function assertSafeApplyUrl(url) {
  const { rejectPrivateOrInvalid, validateUrlSecurity } = await loadCoreGuard();
  if (rejectPrivateOrInvalid(url)) throw new UnsafeApplyUrlError();
  try {
    await validateUrlSecurity(url);
  } catch (err) {

    if (err && typeof err === "object" && "livenessCode" in err && err.livenessCode === "dns_no_addresses") {
      return;
    }
    throw new UnsafeApplyUrlError();
  }
}

function httpUrlForGuard(url) {
  if (/^wss:/i.test(url)) return url.replace(/^wss:/i, "https:");
  if (/^ws:/i.test(url)) return url.replace(/^ws:/i, "http:");
  return url;
}

export async function installApplyEgressGuard(context) {
  const { rejectPrivateOrInvalid, validateUrlSecurity } = await loadCoreGuard();
  const allowed = async (url) => {
    const httpUrl = httpUrlForGuard(url);
    if (rejectPrivateOrInvalid(httpUrl)) return false;
    try {
      await validateUrlSecurity(httpUrl);
      return true;
    } catch {
      return false;
    }
  };
  await context.route("**/*", async (route) => {
    const requestUrl = route.request().url();
    if (!(await allowed(requestUrl))) return route.abort("blockedbyclient");
    return route.continue();
  });
  await context.routeWebSocket(/.*/, async (ws) => {
    if (!(await allowed(ws.url()))) {
      await ws.close({ code: 1008, reason: "blocked" });
      return;
    }
    ws.connectToServer();
  });
}
