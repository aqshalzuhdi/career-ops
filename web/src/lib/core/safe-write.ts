import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

function realWriteDirectory(directory: string): string {
  try {
    return fs.realpathSync.native(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;

    const parent = path.dirname(directory);
    const name = path.basename(directory);
    if (parent === directory || name === "..") throw error;
    return path.join(/* turbopackIgnore: true */ realWriteDirectory(parent), name);
  }
}

export function resolveUserFileWriteTarget(file: string): string {
  let target = file;
  for (let hops = 0; hops < 40; hops++) {
    const parent = realWriteDirectory(path.dirname(target));
    target = path.join(/* turbopackIgnore: true */ parent, path.basename(target));
    let stat;
    try {
      stat = fs.lstatSync(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return target;
    }
    if (!stat.isSymbolicLink()) return target;
    const link = fs.readlinkSync(target);

    target = path.isAbsolute(link) ? link : `${parent}${path.sep}${link}`;
  }
  throw new Error(`${file}: too many levels of symbolic links`);
}

export function atomicWrite(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });

  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(tmp, content, "utf8");
    fs.renameSync(tmp, file);
  } catch (err) {

    try {
      fs.rmSync(tmp, { force: true });
    } catch {

    }
    throw err;
  }
}

export function backup(file: string): string | null {
  let cur: Buffer;
  try {
    cur = fs.readFileSync(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  if (!cur.toString("utf8").trim()) return null;
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const bak = `${file}.bak-${ts}`;

  fs.writeFileSync(bak, cur);
  return bak;
}

export function atomicWriteWithBackup(file: string, content: string): string | null {
  const bak = backup(file);
  atomicWrite(file, content);
  return bak;
}
