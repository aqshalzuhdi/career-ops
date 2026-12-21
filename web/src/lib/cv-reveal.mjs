import fs from "node:fs";
import path from "node:path";
import { cvPdfSelectors } from "./cv-pdf-query.mjs";

export function revealArgv(platform, file) {
  if (platform === "darwin") return { command: "open", args: ["-R", file] };
  if (platform === "win32") return { command: "explorer", args: [`/select,${file}`] };
  if (platform === "linux") return { command: "xdg-open", args: [path.dirname(file)] };
  return null;
}

function relativeInside(root, file) {
  if (!root || !file) return null;
  const rel = path.relative(root, file);
  if (!rel || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
  return rel;
}

function buildFileInfo(file, rel) {
  let sizeBytes = null;
  let updatedAt = null;
  try {
    const st = fs.statSync(file);
    sizeBytes = st.size;
    updatedAt = st.mtime.toISOString();
  } catch {}
  return {
    mode: "headless",
    fileName: path.basename(file),
    relativePath: rel,
    folder: path.dirname(rel),
    sizeBytes,
    updatedAt,
  };
}

/** @param {{ file: string, platform: string, spawn: Function, root: string, env?: Record<string, string | undefined> }} args */
export function revealResolvedFile({ file, platform, spawn, root, env = undefined }) {
  const rel = relativeInside(root, file);
  if (!rel) return { status: 404, body: "tailored CV is unavailable" };
  const fileInfo = () => ({ status: 200, json: buildFileInfo(file, rel) });
  if (platform === "linux" && env && !env.DISPLAY && !env.WAYLAND_DISPLAY) {
    return fileInfo();
  }
  const spec = revealArgv(platform, file);
  if (!spec) return fileInfo();
  let child;
  try {
    child = spawn(spec.command, spec.args, { stdio: "ignore", windowsHide: true });
  } catch {
    return fileInfo();
  }
  if (!child || typeof child.on !== "function") return fileInfo();
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    child.on("error", () => finish(fileInfo()));
    child.on("spawn", () => {
      if (typeof child.unref === "function") child.unref();
      finish({ status: 204, body: "" });
    });
  });
}

/** @param {{ searchParams: URLSearchParams, locate: Function, platform: string, spawn: Function, root: string, env?: Record<string, string | undefined> }} args */
export async function revealCvRequest({ searchParams, locate, platform, spawn, root, env = undefined }) {
  const selectors = cvPdfSelectors(searchParams);
  const located = await locate(selectors);
  if (!located?.file) {
    return {
      status: Number.isInteger(located?.status) ? located.status : 404,
      body: typeof located?.message === "string" ? located.message : "tailored CV is unavailable",
    };
  }
  return revealResolvedFile({ file: located.file, platform, spawn, root, env });
}
