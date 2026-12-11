import fs from "node:fs/promises";
import path from "node:path";

const PLACEHOLDER_MAX_BYTES = 220;

export async function fetchFavicon(domain, fetchFn = fetch) {
  try {
    const res = await fetchFn(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`, {
      headers: { Accept: "image/*" },
      signal: AbortSignal.timeout(3500),
      redirect: "follow",
    });
    if (res.status === 404) return { kind: "miss" };
    if (!res.ok) return { kind: "unknown" };
    const bytes = await res.arrayBuffer();
    return bytes.byteLength > PLACEHOLDER_MAX_BYTES ? { kind: "hit", bytes } : { kind: "miss" };
  } catch {

    return { kind: "unknown" };
  }
}

export async function resolveLogo(candidates, fetchFn = fetch) {
  let unknown = false;
  for (const domain of candidates) {
    const result = await fetchFavicon(domain, fetchFn);
    if (result.kind === "hit") return result;
    if (result.kind === "unknown") unknown = true;
  }
  return { kind: unknown ? "unknown" : "miss" };
}

export async function cacheLogoResult(file, result) {
  if (result.kind === "unknown") return false;
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, result.kind === "hit" ? Buffer.from(result.bytes) : new Uint8Array(0));
    return true;
  } catch {
    return false;
  }
}
