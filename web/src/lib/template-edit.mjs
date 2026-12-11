import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadResolver } from "./template-resolver.mjs";
import { TemplateRefusal, refusalFrom } from "./template-refusal.mjs";
import { assertInsideUserDir } from "./template-ownership.mjs";

export const MAX_TEMPLATE_BYTES = 512 * 1024;

const versionOf = (text) => createHash("sha256").update(text).digest("hex");

function userEntry(resolver, kind, userDir, name) {
  const entry = resolver.listTemplates(kind, { userDir }).find((t) => t.name === name);
  if (!entry) throw new TemplateRefusal(`Template not found: ${String(name).slice(0, 80)}`, 404);
  if (entry.layer !== "user") throw new TemplateRefusal("Only your own templates can be edited. Duplicate this one first.");
  return entry;
}

export async function readUserTemplate(codeRoot, { kind, name, userDir }) {
  const entry = userEntry(await loadResolver(codeRoot), kind, userDir, name);
  const text = await fs.readFile(entry.path, "utf8");
  return { text, version: versionOf(text) };
}

export async function checkTemplateEdit(codeRoot, { kind, name, text, version, userDir }) {
  if (typeof text !== "string") throw new TemplateRefusal("The template text is missing.");
  if (Buffer.byteLength(text) > MAX_TEMPLATE_BYTES) throw new TemplateRefusal(`The template is too large (limit ${MAX_TEMPLATE_BYTES / 1024} KB).`);
  if (text.includes("\0")) throw new TemplateRefusal("The template contains a NUL byte; it looks binary, not HTML.");

  const resolver = await loadResolver(codeRoot);
  const entry = userEntry(resolver, kind, userDir, name);

  await assertInsideUserDir(entry, userDir, { file: true });
  const current = await fs.readFile(entry.path, "utf8");
  if (versionOf(current) !== version) {
    throw new TemplateRefusal("This template changed since you opened it. Reload it, then apply your edit again.", 409);
  }

  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "template-edit-"));
  try {
    await fs.writeFile(path.join(scratch, path.basename(entry.path)), text);
    await fs.cp(path.join(path.dirname(entry.path), "sections"), path.join(scratch, "sections"), { recursive: true }).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });

    try {
      resolver.resolveTemplate(kind, name, { dir: scratch, userDir: null });
    } catch (e) {
      throw refusalFrom(e);
    }
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
  return { path: entry.path, version: versionOf(text) };
}

export function assertVersionUnchanged(file, version) {
  if (versionOf(readFileSync(file, "utf8")) !== version) {
    throw new TemplateRefusal("This template changed since you opened it. Reload it, then apply your edit again.", 409);
  }
}
