
import { extractJsonObject } from "../extract-json-object.mjs";

export function parseScanJsonStdout(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {
    
  }
  return extractJsonObject(text).obj;
}
