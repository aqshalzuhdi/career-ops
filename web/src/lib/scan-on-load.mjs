

import { CHINA_PRESET } from "./employer-preset.mjs";

export function pipelineFindRolesHref() {
  return "/explore";
}

export function shouldStartScanOnLoad(pathname, search) {
  const path = String(pathname ?? "").replace(/\/+$/, "") || "/";
  if (path === "/pipeline" || path.startsWith("/pipeline/")) return false;
  if (path !== "/explore") return false;
  const params = new URLSearchParams(String(search ?? "").replace(/^\?/, ""));
  if (params.get("preset") === CHINA_PRESET) return false;
  return params.get("run") === "1";
}
