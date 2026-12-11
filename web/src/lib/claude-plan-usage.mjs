

import { execFile } from "node:child_process";
import fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prepareCliLaunch } from "./cli-launch.mjs";

const TIMEOUT_MS = 30_000;

export function parsePlanUsage(text) {
  if (typeof text !== "string") return null;
  const rows = [];
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*(Current (?:session|week)[^:]*):\s*(\d+(?:\.\d+)?)%\s*used(?:\s*·\s*resets\s+(.+?))?\s*$/i);
    if (m) rows.push({ label: m[1].trim(), percent: Number(m[2]), resets: m[3] ?? null });
  }
  return rows.length ? { rows } : null;
}

export async function desktopBinaries({ fs = fsPromises, home = os.homedir() } = {}) {
  const out = [];
  const base = path.join(home, "Library", "Application Support", "Claude", "claude-code");
  try {
    const versions = (await fs.readdir(base)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const v of versions) {
      let hashes = [];
      try {
        hashes = await fs.readdir(path.join(base, v));
      } catch {
        continue;
      }
      for (const h of hashes) {
        const bin = path.join(base, v, h, "claude.app", "Contents", "MacOS", "claude");
        try {
          await fs.access(bin);
          out.push(bin);
        } catch {
          
        }
      }
    }
  } catch {
    
  }
  return out;
}

async function run(bin, { exec = execFile } = {}) {

  const cwd = await fsPromises.mkdtemp(path.join(os.tmpdir(), "career-ops-usage-"));
  try {
    return await new Promise((resolve, reject) => {
      const launch = prepareCliLaunch(bin, [
        "-p", "/usage", "--output-format", "json",

        "--setting-sources", "user", "--settings", '{"disableAllHooks":true}',
      ]);
      const child = exec(
        launch.command,
        launch.args,
        { timeout: TIMEOUT_MS, maxBuffer: 1 << 20, cwd, windowsHide: true, env: { ...process.env, NO_COLOR: "1" } },
        (err, stdout) => (err ? reject(err) : resolve(stdout)),
      );

      child?.stdin?.end();
    });
  } finally {
    await fsPromises.rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
}

export async function readPlanUsage({ candidates, exec } = {}) {
  for (const bin of candidates ?? (await desktopBinaries())) {
    try {
      const stdout = await run(bin, { exec });
      const parsed = parsePlanUsage(JSON.parse(stdout)?.result);
      if (parsed) return parsed;
    } catch {
      
    }
  }
  return null;
}
