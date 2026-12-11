import path from "node:path";
import { pathToFileURL } from "node:url";

export async function loadResolver(codeRoot) {
  return import( pathToFileURL(path.join(codeRoot, "cv-templates.mjs")).href);
}
