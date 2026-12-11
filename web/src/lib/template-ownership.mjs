import fs from "node:fs/promises";
import path from "node:path";
import { TemplateRefusal } from "./template-refusal.mjs";

const inside = (child, parent) => child === parent || child.startsWith(parent + path.sep);

export async function assertInsideUserDir(entry, userDir, { file = false } = {}) {

  if (file && (await fs.lstat(entry.path)).isSymbolicLink()) {
    throw new TemplateRefusal("This template is a link to another file, so it is changed where that file lives, not here.");
  }
  const root = await fs.realpath(userDir);
  const real = await fs.realpath(file ? entry.path : path.dirname(entry.path));
  if (!inside(real, root)) {
    throw new TemplateRefusal("This template is in a linked folder, so it is changed where it lives, not here.");
  }
}
